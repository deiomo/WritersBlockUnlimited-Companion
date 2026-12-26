// All geometry is local. The model can select a pose and a facing direction,
// but never supplies markup, SVG attributes or executable drawing commands.
const bones = {
    stand: 'M0 23V49 M-14 46L0 29L14 46 M-11 75L0 49L11 75',
    walk: 'M3 23L0 49 M-15 43L3 29L15 39L20 32 M-18 75L0 49L14 60L16 75',
    run: 'M9 23L0 49 M-14 44L-8 29L8 29L19 41L27 26 M-24 55L-12 66L0 49L21 51L28 69',
    sit: 'M-7 23V51H15V75 M-6 29L2 45L14 48 M-7 51L-1 74',
    kneel: 'M0 23V51 M0 29L10 43L21 44 M-21 74H0V51L19 52L22 74',
    reach: 'M4 23L0 49 M-12 12L4 29L22 8 M-11 75L0 49L11 75',
    point: 'M0 23V49 M-14 46L0 29H28 M-11 75L0 49L11 75',
    guard: 'M2 23L0 49 M-3 16L-10 39L2 29L16 37L21 16 M-20 75L0 49L17 56L23 75',
    fall: 'M13 33L-2 54 M-10 15L10 37L27 27 M-28 47L-2 54L6 70L22 74',
    lie: 'M14 65H-10L-30 72 M11 65L-1 53L-14 68 M-10 65L-19 51L-30 69',
};

function svg(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
}

export function drawPoses(poses) {
    const stage = document.createElement('div');
    stage.className = 'wh-poses';
    for (const { name, pose, facing } of poses) {
        const figure = document.createElement('figure');
        const image = svg('svg', { viewBox: '0 0 76 80', 'aria-hidden': true });
        const group = svg('g', { transform: 'translate(38 0) scale(' + (facing === 'left' ? -1 : 1) + ' 1)',
            fill: 'none', stroke: 'currentColor', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
        const [x, y] = { walk: [3, 15], run: [9, 15], sit: [-7, 15], reach: [4, 15], guard: [2, 15],
            fall: [18, 26], lie: [22, 65] }[pose] ?? [0, 15];
        group.append(svg('path', { d: bones[pose] }), svg('circle', { cx: x, cy: y, r: 8 }),
            svg('circle', { cx: x + 4, cy: y, r: 1, 'stroke-width': 2 }));
        image.append(group);
        const caption = document.createElement('figcaption');
        caption.textContent = name + ' · ' + pose;
        figure.append(image, caption);
        stage.append(figure);
    }
    return stage;
}
