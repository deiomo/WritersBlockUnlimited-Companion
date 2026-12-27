// Model output is untrusted. Keep the original compact blocks as message
// data and build a fresh, restricted display tree every time they are shown.
export const VISUALS = ['poses', 'objects'];

const posePrompt = `### Tracker: pose visuals
Append one compact raw HTML block (omit code fences and commentary) containing a wrapping <div> with one inline <svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">, a light background rect or visible border, and colored stick-figure lines and circles depicting the scene's pose.`;

const objectPrompt = `## rule: in-world html visuals
frequently render on-page in-world objects (texts, phone screens, letters, notes, signs, menus, receipts, newspapers, item cards) as compact html while keeping narration and dialogue plain prose.
* wrap each visual in one container <div> under ~1200 characters with zero blank lines or indentation inside html.
* use inline styles with explicit background and text colors matching real materials (paper, screen, neon, chalk, ink); if animating, use one short <style> block with uniquely prefixed classes (e.g. .v7-note).
* keep visuals pure self-contained html/css (omit <script>, external images, links, and iframes).`;

export function visualRules(keys, rules) {
    const pose = keys.includes('poses');
    const objects = keys.includes('objects');
    if (!pose && !objects) return;
    if (pose) rules.push(posePrompt);
    if (objects) rules.push(objectPrompt);
    rules.push('Visuals are display only. Never use the illustrations to infer facts or actions or copy them into other fields. Start with the JSON below, keep the visual placeholders empty in JSON, then append only the requested raw div blocks after its closing brace, without headings.'
        + (pose ? ' Draw one SVG pose first.' : '')
        + (objects ? ' Show up to three separate objects established in the current scene, without SVG. If none are present, omit the object blocks.' : ''));
}

// Recognize complete outer divs, including nested phone screens and cards.
// This only separates the response. It never authorizes markup for display.
export function blocks(source) {
    if (typeof source !== 'string') return [];
    const input = source.slice(0, 20000);
    const result = [];
    let start, depth = 0;
    for (const token of input.matchAll(/<\/?div\b[^>]*>/gi)) {
        if (token[0][1] !== '/') {
            if (depth++ === 0) start = token.index;
        } else if (depth && --depth === 0) {
            const block = input.slice(start, token.index + token[0].length);
            const svg = /<svg\b/i.test(block);
            if (block.length <= (svg ? 8000 : 1200)) result.push({ svg, block });
            if (result.length === 4) break;
        }
    }
    return result;
}

export function readVisuals(source, keys) {
    if (!VISUALS.some(key => keys.includes(key))) return {};
    const found = blocks(source);
    const hud = {};
    if (keys.includes('poses')) {
        const pose = found.find(item => item.svg);
        if (pose) hud.poses = pose.block;
    }
    if (keys.includes('objects')) {
        const cards = found.filter(item => !item.svg).map(item => item.block);
        if (cards.length) hud.objects = cards.slice(0, 3);
    }
    return hud;
}

const htmlTags = new Set('div p span header footer section article h1 h2 h3 h4 h5 h6 small strong em b i u s time br hr code pre ol ul li dl dt dd table thead tbody tfoot tr td th sub sup mark blockquote'.split(' '));
const svgTags = new Set('svg g line circle ellipse rect path polyline polygon text tspan title'.split(' '));
const svgAttrs = new Set('x y x1 x2 y1 y2 cx cy r rx ry width height viewBox fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray opacity fill-opacity stroke-opacity points d transform text-anchor font-size font-weight'.split(' '));
const properties = new Set(('color background-color opacity display flex flex-direction flex-wrap align-items justify-content gap row-gap column-gap grid-template-columns grid-column width max-width height max-height padding padding-top padding-bottom padding-left padding-right margin margin-top margin-bottom margin-left margin-right border border-top border-bottom border-left border-right border-radius border-color border-style border-width box-shadow box-sizing text-shadow font font-family font-size font-weight font-style line-height letter-spacing word-spacing text-align text-decoration text-transform white-space vertical-align overflow overflow-wrap transform transform-origin animation animation-name animation-duration animation-iteration-count animation-timing-function animation-direction animation-delay').split(' '));
const className = /^[a-z][\w-]{0,40}$/i;

function copyStyle(source, target) {
    if (!source) return;
    for (const key of properties) {
        const value = source.getPropertyValue(key);
        if (value && value.length <= 220 && !/[\\{};@]|(?:url|var|attr|image|env|paint)\s*\(/i.test(value)) {
            target.setProperty(key, value);
        }
    }
    const image = source.backgroundImage;
    if (image && image.length <= 220 && /^(?:linear|radial)-gradient\(/i.test(image)
        && !/[\\{};@]|(?:url|var|attr|image|env|paint|image-set)\s*\(/i.test(image)) target.backgroundImage = image;
    for (const key of ['fill', 'stroke']) {
        if (source[key] === 'none' || (source[key] && CSS.supports('color', source[key]) && !source[key].includes('var('))) {
            target[key] = source[key];
        }
    }
    if (source.strokeWidth) target.strokeWidth = source.strokeWidth;
}

// Copy only simple class rules and keyframes into this card's shadow root.
// No selectors can reach the host page and no resource URLs are accepted.
function animations(text, root) {
    if (!text || text.length > 700 || /[\\]|@(?!keyframes\b)|url\s*\(/i.test(text) || !globalThis.CSSStyleSheet?.prototype.replaceSync) return;
    const sheet = new CSSStyleSheet();
    const declarations = source => {
        const style = document.createElement('span').style;
        copyStyle(source, style);
        return '{' + style.cssText + '}';
    };
    sheet.replaceSync(text);
    const safe = document.createElement('style');
    for (const rule of sheet.cssRules) {
        if (rule.selectorText?.startsWith('.') && className.test(rule.selectorText.slice(1))) {
            safe.textContent += rule.selectorText + declarations(rule.style);
        } else if (rule.type === CSSRule.KEYFRAMES_RULE && className.test(rule.name)) {
            const frames = [...rule.cssRules].map(step => step.keyText + declarations(step.style));
            safe.textContent += '@keyframes ' + rule.name + '{' + frames.join('') + '}';
        }
    }
    root.append(safe);
}

function card(raw, pose) {
    const frame = document.createElement('div');
    frame.className = 'wh-visual' + (pose ? ' wh-pose' : '');
    const root = frame.attachShadow({ mode: 'open' });
    const template = document.createElement('template');
    template.innerHTML = raw;
    let count = 0, svgCount = 0;
    function copy(node, parent, inSvg = false, depth = 0) {
        if (++count > 220 || depth > 15) return;
        if (node.nodeType === Node.TEXT_NODE) {
            parent.append(document.createTextNode(node.data));
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.localName;
        if (tag === 'svg' && (!pose || svgCount++)) return;
        const svg = inSvg || tag === 'svg';
        if (!(svg ? svgTags : htmlTags).has(tag)) return;
        const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
        if (svg) {
            for (const { name, value } of node.attributes) {
                if (!svgAttrs.has(name) || value.length > 2400 || /[\\]|(?:url|var)\s*\(/i.test(value)) continue;
                if (['fill', 'stroke'].includes(name) && value !== 'none' && !CSS.supports('color', value)) continue;
                el.setAttribute(name, value);
            }
        }
        for (const cls of node.classList) if (className.test(cls)) el.classList.add(cls);
        copyStyle(node.style, el.style);
        if (tag === 'svg') {
            el.setAttribute('width', '200');
            el.setAttribute('height', '200');
            el.style.cssText += ';width:200px;height:200px;max-width:100%;display:block;margin:auto;box-sizing:border-box;border:1px solid #89929b;background-color:#f7f6ef';
        }
        parent.append(el);
        for (const child of node.childNodes) copy(child, el, svg, depth + 1);
    }
    const wrapper = template.content.firstElementChild;
    if (wrapper?.localName === 'div') {
        copy(wrapper, root);
        if (!pose) animations(wrapper.querySelector('style')?.textContent, root);
    }
    const base = document.createElement('style');
    base.textContent = '*{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere} @media(prefers-reduced-motion:reduce){*{animation:none!important}}';
    root.append(base);
    if (pose && !svgCount) root.append('No pose available');
    return frame;
}

export function drawVisuals(value, pose = false) {
    const stage = document.createElement('div');
    stage.className = 'wh-visuals';
    for (const raw of Array.isArray(value) ? value : [value]) stage.append(card(raw, pose));
    return stage;
}
