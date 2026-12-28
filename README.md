# Writer's Block Unlimited Companion

A SillyTavern extension for keeping characters, places and trackers consistent across replies. Each chat has a searchable codex and an optional floating HUD. Built for Writer's Block Unlimited V5, it can also read ordinary story replies from other presets. Custom output formats can affect extraction.

## Install

1. Install this repository through SillyTavern’s extension installer. For manual installation, create `SillyTavern/data/<your-user>/extensions/WritersBlockUnlimited-Companion/` and place the repository files directly inside it. This distribution keeps the JavaScript modules and tests alongside `index.js`.
2. Reload SillyTavern, open a chat and select **Extensions → Writer's Block Unlimited Companion**.
3. Check **Keep companion on across chats** to enable it everywhere, or **Enable the companion for this chat** to use it here only. Click **Update now** to read the latest story reply, or continue the story. **Open codex** lets you browse profiles and create your own.

To update a previous installation, replace the existing extension files and reload SillyTavern. Version 0.11.1 improves name matching, delayed assignments and privacy across successive reveals. Existing messages remain readable. The new features use the normal Codex update request. No extra AI calls or simulation systems are required.

No build step, custom regex, preset edit or other companion is required. The preset's own Director's Notes are optional.

## Use trackers without the codex

1. Enable the companion and check **HUD only** in its extension menu. The floating HUD opens automatically.
2. In **Setup**, select trackers, writing assistants or visuals. With no tools selected, the companion makes no update requests. **Update** reads the latest reply. Automatic updates and catch-up use the same schedule, connection profile, history limits and lorebook access as usual.
3. Leave **Use saved details in story replies** on to share selected tracker details. Assistant ideas and both visual tools stay out of story prompts and later updates. **HUD history → Story context** previews what the companion sends. Use **History** to review or revert individual changes.

HUD only asks the AI for the selected HUD fields. It skips character and location profiles, codex scene notes, A-Life, Nemesis and News. The World Activity tracker can still suggest background events if selected. Existing profiles, edits, pins and simulation records remain saved. Turn off **HUD only** to resume the codex and restore your previous HUD visibility setting. Catch-up in full mode can fill missing codex records from the time you used HUD only.

Check **Reuse settings for new chats with [character name]** to remember this choice along with your HUD theme, tools and selected lorebooks.

## Choose how you play

In **Extensions → Writer’s Block Unlimited Companion → How do you play?**, choose a mode for this chat.

- **Director** treats your messages as instructions. “Have Ana consider leaving” gives context. The tracker waits for story evidence before recording a departure.
- **Roleplay** treats your messages as the player character’s speech and actions. The tracker uses the player’s name when available and follows their point of view for personal HUD fields. Trying to open a door leaves the outcome unresolved until the story establishes it. Start an aside with `OOC:` to exclude the exchange.

Mode changes affect new requests. Existing records stay in place. Select **Update now** to reread the latest reply.

## Catch up on an existing chat

1. Choose **Chat history & lorebooks** and **AI connections** first. Catch-up uses the same permissions and connection as ordinary updates.
2. Open **Catch up on earlier replies** and choose 1, 5, 10, 25 or all remaining replies. Check the request count before starting. **Each missing reply uses one AI request and may cost money.**
3. The companion processes the active timeline from oldest to newest, saving each result on its own message and swipe. It skips the initial greeting, system messages, OOC exchanges, user directions and replies with a valid saved update. Gaps from a less frequent schedule are eligible too.
4. **Stop after this reply** finishes the current request. Start again to process the remaining gaps. Changing chats, editing messages or changing swipes can interrupt a batch. Failed requests leave completed replies intact. A truncated response or a missing HUD report stops catch-up at that message. **Retry message** targets the failed reply while it remains unchanged. Restart catch-up to continue the batch. Retrying can incur another charge. A failed or truncated refresh leaves the previous record in place.

## Names, aliases and identity reveals

Suppose you meet **The Fox** in message 12. In message 87, Mara learns that The Fox is **Elias Vale**. The Codex can keep one character with the same profile ID, role, relationships and history. Search for either name. Rewind to message 86 and the Codex will know him as The Fox again. A place such as **The Old House** can become **The Royal Palace** the same way.

- **Automatic reveals** require the update model to mark a link as confirmed. One verbatim passage from the newest story reply must contain both names separately and directly identify one as the other. Use **Update identity** for unusual wording. “Tomas Vale arrived” cannot prove that Tomas and Tomas Vale are the same person. The companion checks for common denials, questions and conflicting claims. Claims, suspicions and false names stay separate from the confirmed name. A quote check cannot establish whether a character is lying. Review the evidence on the profile.
- **Update identity** lets you record a name and choose Unknown, Suspected, Claimed, False or Confirmed. Add a reason and the names of witnesses. Select **Common knowledge** for a public reveal. A confirmed change keeps the old name searchable. If the other profile already exists, review the merge first.
- **Possible match** flags overlapping names or an uncertain link. **Review merge** opens a comparison with the candidate selected. Start from the profile whose name you want to keep. **Keep separate** dismisses the suggestion for that pair and prevents future automatic identity merges on that timeline. You can still merge manually. A shared nickname alone cannot select between multiple owners.
- **Private identities** use the earlier name in structured story references when no recorded witness is in the scene. Each private name keeps its own witnesses, even after a later reveal. With a witness present, the prompt identifies who knows the name. The Codex and the background updater can still see the full profile. Chat text, free-form notes, independent trackers and lorebooks can contain the name. Check **Story context** when secrecy matters.
- Identity changes and duplicate decisions follow the message and swipe. Rewind past a reveal to restore the earlier profiles. Old updates have no recorded reveal evidence. Use **Update identity** or **Merge duplicate** to correct older entries.

### Review duplicates in Manage

Open **Codex → Manage**. Review runs locally and follows the active swipe. If a rewritten scene replaces either original profile, new merges pause along with their pins and locks. Manage lists these paused merges. Restoring the original profiles resumes them.

- **Unresolved names** holds details when a short name has several possible owners or needs a safety check. A unique first name can update ordinary details without becoming a permanent alias. Accents, punctuation and word boundaries distinguish names such as Renée and Renee, K-9 and K9, or Jin Sun and Jinsun. Choose **Assign** to apply the observation now, **Create** for a separate character, or **Dismiss** to ignore it. An assignment keeps newer details, locked fields and details reported under the full name on the same turn. It can still fill in other fields from the earlier observation. Use the profile editor for life status and identity changes.
- **Review duplicates** lists suggested character and location pairs. Select each profile once, choose the name to keep, then review the fields before confirming. **Keep separate** saves immediately. Use **Merge duplicate** on a profile for a pair missing from the suggestions. Resolve private identities first. Shorten oversized lists or notes before merging.
- **Require review** sends future tracker proposals to combine two existing profiles to manual review in this chat. A verified reveal can still rename a single profile. Changing the setting leaves previous decisions in place. Refreshing a reply with **Update** replaces its report.
- **Undo merge** reverses the most recent manual merge or batch saved on a message, including its locks and pins. Later tracker observations replay. A later manual change can depend on the merge, so it closes this undo option. Up to 20 consecutive merges are undoable on a single message. This shortcut is unavailable for merges made before the first message.

## NPC relationships and development

Open **Characters → Edit** to change these fields. The normal field locks apply.

| Field | What to enter |
|---|---|
| Relationships | One line per person, such as “Mara — trusts her after the rescue”. Mara can have a different opinion of him. |
| Personal memories | Events this character remembers, one per line. |
| Concealed information | Secrets this character keeps from others, one per line. |
| What they know and what they wrongly believe | Separate knowledge from mistaken beliefs. |
| Condition and life status | Injuries, recovery and an explicit status of alive, missing or deceased. Absence alone does not establish a death. |

Updates add memories and secrets and revise individual relationships by name. **Development history** shows up to 60 recent changes per profile, with the message, earlier value, new value and a reason when supplied. A character’s first recorded message can differ from their actual introduction if you started tracking later. The same history covers changes to places.

**Filter characters** lets you browse active, recurring, background, missing, deceased or archived characters. The default list hides archived entries. Search by name to find one, or select Archived and use **Restore**. Minor characters automatically move to the archive after 30 full Codex updates with no profile update or recorded appearance. A new appearance can bring them back. Pin someone major to keep them on the list, or use **Archive** and **Restore** for a manual choice.

Archived characters stay searchable and can return to story context when mentioned or present. They and deceased characters are excluded from individual off-screen simulation suggestions. Other characters can still remember them. A-Life and Nemesis can use conditions and relationships when enabled. **HUD only** leaves Codex tracking paused.

## Manage profiles

- **Codex → Manage → Export profiles** downloads the visible characters and locations in WBU JSON format. **Import profiles** previews the count and adds new names at the current message. It skips duplicate names, aliases, ignored entries and invalid profiles. Deleting that message removes the import. A file can contain up to 1,000 characters and 1,000 locations, with a 25 MB file limit.
- **Export lorebook** downloads a separate World Info JSON file. Import it through SillyTavern’s World Info menu. It uses names, aliases and location keys as triggers. Both exports include profile fields, including archived entries, real names, relationships and secrets. They leave out identity visibility rules, development history, suggested simulation moves, locks, settings and chat history. Review profiles for sensitive information before sharing a file.
- **Ignore** hides a profile and skips matching updates for this chat. Add names ahead of time in **Manage**. Select **×** beside a name to reveal previously stored entries. This list only filters profiles. Mentions in scene notes, other profiles, chat history and lorebooks can still reach the AI. The ignored list stays with the chat.

## Review and correct the codex

- **Codex → Characters or Locations → Edit** has a **Lock** checkbox beside each editable field. Lock an existing field without retyping it, or edit a value to lock it automatically. Uncheck Lock and save to let later observations change the value. A locked blank stays blank.
- **Merge duplicate** starts from the profile you want to keep. Select a duplicate, review the combined details and choose between any conflicting values. The other name becomes an alias or location trigger. A future update under that name goes to the kept profile. The kept profile’s pin takes priority if both are pinned.
- **Codex → History** shows before and after values for AI updates on the selected timeline, including active HUD and simulation fields. Select a message and choose **Revert** on a field. This writes a one-time correction at the current message, so later updates can change it again. Unlock protected fields first. A new profile can also be removed as a whole. Rewinding past a correction or merge restores the earlier state.
- Each reply and swipe can hold a full update and a separate HUD-only report. History includes standalone reports even if you turn the panel off. Repeating a successful update replaces the record for that mode. History compares the saved update with earlier records using the currently enabled tools. It excludes manual changes on the same message.

## Limit story context

Under **Use saved details in story replies**, set **Story context budget** to a token limit. Zero keeps the existing per-profile and relevance limits without adding an overall cap. Open **Codex → Story context** to see the actual notes, count and any trimming. The companion measures the wrapped text using SillyTavern’s tokenizer when available. If counting fails, it uses a conservative UTF-8 byte estimate and labels it in the preview.

When the full prompt is too large, the companion tries individual tracker values first. Health, time, hunger and thirst come before large inventories. Oversized blocks can be skipped to fit smaller ones. A very low limit can leave the prompt empty. The limit applies only to the companion’s contribution to the story prompt. It leaves full saved profiles, draft requests, background updates and other parts of your preset unchanged.

## Rewinding a story

The codex header shows the current message and, when there are alternatives, the selected swipe. Changes follow the chat automatically. No setup or extra AI request is needed to rewind.

For example, if a character is healthy at the bridge and later gets injured at the palace, deleting the palace scene restores the earlier health and location. A character you created while at the palace also disappears from the codex when you remove the message where you saved them.

- **Delete recent messages** to return to the state recorded through the last remaining message. Characters, locations, tracker values, HUD ideas and poses, A-Life, Nemesis, news and story context follow the remaining records. Story context still excludes assistant suggestions and visuals.
- **Switch swipes** to see the selected alternative’s records. A fresh alternative has no automatic record until it gets an update. Swipe back to see the original again. Swipe and regenerate requests leave out the reply being replaced.
- **Save an entry, edit, undo, pin or unpin** to attach that change to the latest message, including a user message. Deleting an undo brings the earlier edit back. Changes made on the same message and swipe share one position. An unsaved draft has no effect.
- **Edit the text of a reply** to invalidate its automatic record. Click **Update** to refresh the latest edited reply. Manual changes stay attached to the message. Removing or editing a message in the middle leaves later messages and their own records in place.
- **Choose an update schedule**. With manual or less frequent updates, the HUD shows the most recent tracked reply that remains. Select **After each reply** for the finest automatic history. Repeating an update on one reply replaces its automatic record.

Old manual profiles, edits and pins saved before version 0.6.0 have no recorded message position. They form the starting point of that chat, as do entries you create before the first message. Rewinding changes the story data while keeping your current settings, including HUD tools, connection profiles and lorebook access.

## Reuse settings for new chats with the same character

1. Open a one-on-one chat and set it up the way you like. In **Chat history & lorebooks**, select your lorebooks and choose what updates and profile drafts may read.
2. Check **Reuse settings for new chats with [character name]** near the top of the companion menu. The saved book count appears below the checkbox.
3. Start a new chat with that card. It gets its own copy of your settings, including the selected lorebooks, their access rules and history limits, local enable switch, play mode, update schedule, story sharing, token budget, HUD theme and tools, and optional world systems.

The new story starts with a fresh codex. Profiles, field locks, pins, message history, tracker values, simulation events and a temporary pause stay with the old chat. Creating the chat makes no AI request. Your normal update schedule applies to new replies.

Changing a setting while reuse is on updates that preference for future chats with this card. Book selections and their two access rules are saved together. Opening a previous chat leaves it and your defaults unchanged. If its setup differs, **Use this chat’s full setup instead** replaces the saved defaults with its settings. Uncheck the option to forget the defaults without changing existing chats.

The option uses the character card’s avatar filename, so two cards can have the same display name. Group chats are excluded. The companion follows SillyTavern’s card rename and delete events. Keep the original card if you want its settings to carry over.

## Switching characters and chats

Check **Keep companion on across chats** once. It stays on for existing and new chats, including group chats, and survives a reload. Switching chats restores the current story’s notes without requesting an AI update. By default the next eligible story reply triggers an update, which can cost money. Set **When to update** separately for each chat.

- **Pause the companion in this chat** stops updates and sharing, hides the HUD and keeps the saved codex. Uncheck it to resume. The pause applies only while cross-chat activation is on.
- Turn **Keep companion on across chats** off to restore each chat’s own enable switch. Previously enabled chats stay enabled.
- Each chat keeps its own profiles, pins, edits, HUD tools, world systems, history limits and lorebook selection. Your saved AI connection choices and HUD position still apply across chats.

## Finding lorebooks

Open **Chat history & lorebooks**. Choose **Keyword matches** or **Any enabled entry** for updates or new profiles to show **Choose lorebooks**.

Type part of a book’s name in **Search lorebooks by name**. For example, `west cafe` finds *Café in Westport*. Search uses titles only. It reads no entries and makes no AI requests. Use **Selected only** to review checked books, including any that have become unavailable. **Clear** or Escape removes the search text. Switching chats clears both filters.

Filtering never changes which books the AI can read. Hidden selections still count. Uncheck a book to remove it from this chat’s selection. If a book has moved or been renamed, choose **Refresh list** and select its current name.

## What can the AI read?

Open **Chat history & lorebooks** in the extension menu. The two sections control separate tasks in this chat. The defaults work without any setup.

| Previous label | Where to find it | What it does |
| --- | --- | --- |
| Update history | Updating the codex & HUD → Chat messages | Sets how far back the AI reads when refreshing the codex and trackers. The default is six messages including the latest story reply. |
| Update lorebooks | Updating the codex & HUD → Lorebook entries | Lets the AI consult selected World Info entries during an update. It leaves the books unchanged. |
| Draft history | Creating a character or location → Chat messages | Adds recent messages to your written description when you use **+ New → Draft from brief**. It starts off. |
| Draft lorebooks | Creating a character or location → Lorebook entries | Lets the AI use selected World Info entries when writing a profile from your description. It starts off. |

For example, to create a shopkeeper who fits a city in your lorebook, leave **Chat messages** at **No chat messages** under **Creating a character or location**. Select **Keyword matches**, check the city lorebook and include the city's keyword in your description. You can leave lorebook access off for regular updates.

Both tasks use relevant codex notes. **Use saved details in story replies** controls the other direction. Turn it on to give the story AI continuity notes, or off to keep the companion for your own reference.

## Edit the clock and trackers

1. Select **Setup → Time**. An update asks the model for the current story time in hours and minutes. The HUD displays `6:02 AM` or `6:02 PM`. Noon, midnight and 24-hour times are converted automatically. The clock follows the story. If no exact time is established, the model estimates one from the scene. A vague follow-up keeps the previous clock when available.
2. Use **Trackers → Edit values** to set an exact time, enter health percentages, edit inventory one item per line, or correct other tracker values. These corrections follow the current message and swipe. They require no AI call. The next update can advance them.
3. Check the change indicators to see what moved since the previous report. **Show brief update notifications** in Extensions controls the short list of changed profiles and trackers. Catch-up uses its progress counter.

## Customize the HUD

- **Setup → Manage trackers** lets you move selected trackers up or down. **Show** controls visibility. **Guide** shares a value with the story AI when **Use saved details in story replies** is on. Selected trackers remain available to the update model even when Guide is off. Uncheck the tool in Setup to stop tracking it. Your chat text, selected lorebooks or independent profile details can still mention the same facts.
- **+ Custom tracker** adds a named text value. Try “Mana” with the instruction “Track available mana out of 30. Subtract only confirmed spell costs.” Save it, then update or enter a starting value. Custom instructions go to the update model. Each setup supports up to 30 custom trackers.
- **Setup → Appearance** changes width, text size, opacity, visible sections and notifications. Setup stays accessible even if both report tabs are hidden.
- **Setup → Saved setups** saves, loads or deletes named combinations of tools, custom instructions, Show and Guide choices, ordering and appearance. These are available across chats. Loading a setup leaves the story, global sharing switch, connection profiles and lorebook permissions alone.

## Floating HUD

1. Enable **HUD only** or check **Show the floating HUD** alongside the codex. Click **Configure HUD**.
2. Open **Setup → Themes** to change the look of the panel. The change is immediate, even during an update. It keeps your selections and uses no AI request.
3. Check the individual trackers and assistants you want. A new HUD starts with Midnight and no tools checked. For a director-led scene, try Chapter, Objective, Location, Characters in scene and Subtext. For survival, add Hunger or Thirst independently.
4. Click **Update** to read the latest reply. Switch between **Trackers** and **Assistants**. Expand a suggestion and use **Copy** to put it in your next direction.

Drag the title bar to move the HUD or focus the handle and use the arrow keys. Minimize it with **−**. The panel remembers its position across chats. **Reset position** in Extensions brings it back. Each chat remembers its own theme and tools.

| Theme | Appearance |
| --- | --- |
| Midnight | The moon, stars, gold trim and serif type from WBU Bare Essentials |
| Spotlight | Director’s Notes with a violet grid, scene tiles, numbered sections and a highlighted objective |
| Aurora | The Roleplay field journal with colour-coded panels for hunger, thirst and ailments |
| Evergreen | The original compact teal companion style |

**Standalone trackers** are grouped by subject. Each checkbox controls one HUD field. Selecting a theme never enables trackers or changes what goes to the AI.

| Section | Choices |
| --- | --- |
| Scene | Chapter, objective, location, date, time, weather, characters in scene and subtext |
| Survival & condition | Day count, health, hunger, thirst, physical state, internal state, temporary ailments and pregnancy |
| Equipment & world | Equipped / attire, currency, held items, inventory and world activity |
| Visuals | Pose Visuals, 👁️HTML In World Objects👁️ |

The codex continues to record scene details for character and location continuity even with no HUD tools selected. Health shows bars when the model supplies percentages. World Activity can suggest background events even with A-Life off. When simulation is on, the model is asked to keep those possibilities consistent with the simulated world.

**Setup → Visuals** has two independent choices. **Pose Visuals** asks the update model for a 200 × 200 SVG drawing of the scene using colored stick figures. Older pose lists still render. **👁️HTML In World Objects👁️** asks for compact in-world notes, texts, screens, receipts, menus and similar objects when present. It accepts up to three cards of 1,200 characters each. Both visuals appear under Trackers and rewind with the chat. The renderer rebuilds allowed shapes, text and styles in isolated panels, including simple class animations. Scripts, external media, links and embedded frames are excluded. Complex layouts may be simplified.

Visuals use the existing update request and can increase output tokens. The model should return JSON followed by the requested raw blocks. Some models or strict JSON-only providers may omit those blocks. The extension also recognizes HTML strings in the corresponding JSON fields.

**Writing assistants** include Plot Director, Brainstormer, Plot Threads Tracker, Trope Spotter and Chaos Suggester. Their output and both visual tools stay in the HUD. The companion never adds them to the story prompt, drafts or later updates. Plot Threads Tracker checks for unresolved threads in the available story excerpts and codex each time. To use a pitch, copy it into your own direction.

**Use saved details in story replies** is on by default. Enabled trackers with Guide checked can influence the next story reply. Health contributes the character’s condition and percentage, while its progress bar is purely visual. The prompt asks the model to keep private knowledge separate by character. Check its results, especially when secrets or mistaken beliefs matter. World Activity supplies possible background events that remain unconfirmed until established in the story. Turn sharing off to use the companion for reference only. Open **Codex → Story context** to inspect the exact notes for the next reply.

With the codex active, one request updates the HUD and codex together. It shares the update schedule, connection profile, history and lorebook settings. Additional tools can increase token costs. Turn off matching blocks in the WBU preset if you want to avoid duplicate output in the story.

## Connections and reference material

Under **AI connections**, choose a SillyTavern Connection Manager profile for each task. For example, use a smaller model for automatic updates and a creative writing model for character drafts. You can choose a third connection for locations. These choices leave the story connection unchanged.

| Task | Default connection | Default chat history | Default lore access |
| --- | --- | --- | --- |
| Automatic and manual updates | Current story connection or your saved profile | Six messages including the newest reply | Off |
| Character drafts | Same as codex updates | Off | Off |
| Location drafts | Same as codex updates | Off | Off |

**Current story connection** follows whichever connection you are currently using. **Same as codex updates** follows the update selector. If a selected profile becomes unavailable, choose a replacement in Extensions. The companion stops that request to avoid sending material to a different provider.

Under **Chat history & lorebooks**, set history and lore access separately for updates and drafts. The two draft types share these source settings. All requests include relevant codex notes. The **Use saved details in story replies** switch independently controls what goes back to the story model.

- **History** ranges from the latest story reply alone for updates, or off for drafts, up to 100 eligible messages. The most recent messages take priority within a 60,000-character budget, with the opening and ending preserved when a message must be shortened. Drafts also include your brief.
- **Keyword matches** includes constant entries and entries whose literal World Info keys match the selected messages or writing brief. It respects explicit case, whole-word and secondary-key conditions. This is a local lookup, with no regex execution, probability rolls or recursive activation.
- **Any enabled entry** also allows entries without matching keywords. Matches come first, followed by constants and other enabled entries. Within each group, higher ordering values come first.
- **Choose lorebooks** appears when either lore option is on. Check one or more books for this chat. Both tasks draw from the same selection when enabled. Choose **Refresh list** after creating or renaming a book. Disabled entries are skipped. Up to 24 entries can contribute up to 3,000 characters each, capped at 12,000 characters of lore text per request.

Only select material you want the chosen provider to receive. The selected books can include inactive World Info books and entries containing spoilers. Longer requests can increase costs or exceed your model's context window. References are read at request time. The companion never writes to the books. The model can incorporate facts from them into its generated profiles.

## Writer’s Workbench profiles

The companion uses the [Writer’s Workbench](https://github.com/deiomo/Writers-Workbench) **Side character** form for every cast member, including major characters. The **Location** form covers places from a room to a world. The companion works independently. It does not sync or modify a Workbench project.

- **Characters** have identity, current status, look, body language, story function, cast connections, personality tags, behavior triggers, knowledge, mistaken beliefs, wants, quirks, voice, example dialogue and notes. Aliases and full names help retrieve the right profile.
- **Locations** have type, scale, parent and contained places, trigger words, senses, access, traffic, actions, objects, people, rules and dangers, layout, changes over time and notes. Enter a layout as prose and location links as names. Custom trigger words replace name matching for mentions. The current location still loads by name.
- **Edit** uses one line per list item. Automatic updates accept up to eight items per list. Manual and merged lists can hold up to 64. Separate aliases and trigger words with commas. Empty sections are hidden in the reading view.
- **Copy profile** copies the full tagged text for pasting into a lorebook or prompt. Workbench trigger words are matching metadata and stay outside the text. The story model gets shorter profiles with a size limit per character or location.
- **Upgrading from 0.1** works by replacing the old extension files and reloading. Older chat entries and director edits are translated as they are read. Details without a direct equivalent, such as backstory, appear under Notes.

## Direct a scene

- **Update** reads the latest story reply and recent context. After the first eligible reply, choose every reply, every two or three replies, or manual updates. New chats start with the codex off unless **Keep companion on across chats** is enabled.
- **Codex** above the chat box opens Characters and Locations. Search by name or detail. The tracker records established details such as voice, relationships, appearance, personality, layout, atmosphere and landmarks. It includes the protagonist and interprets user messages according to the selected mode.
- **+ New** lets you write an entry yourself or give the model a brief. Try “A ferry operator who remembers everyone by their shoes.” Choose **Draft from brief**, review the fields and **Save entry**. Drafts may invent details and stay out of the story until saved.
- **Edit** lets you lock individual values. **Undo edits** releases saved overrides, including a manually created entry if it has no other record. Earlier one-time corrections and merges remain on their own messages.
- **Pin major** gives a character more space when present or mentioned. **Pin minor** keeps notes brief. **Unpin** restores automatic ranking based on recurrence, model labels and any enabled A-Life threads.
- **Story context** shows the current continuity notes for the next normal reply. Characters and locations present or mentioned recently receive details. Other entries may appear by name. Disable **Use saved details in story replies** to keep the codex for your own reference.

## Optional world systems

All three switches start off and operate independently in the current chat.

| Switch | What it adds |
| --- | --- |
| A-Life | Possible off-screen developments, activities, goals, relationships and faction changes |
| Nemesis | Rivalries, remembered setbacks, adaptations and possible next moves |
| News | Reports marked as facts or rumours |

When A-Life or Nemesis is enabled, the tracker also gets short summaries of up to six off-screen characters and four other places. It can use a rival’s goals, beliefs and past setbacks together with a location’s exits, rules and occupants. With both enabled, it is instructed to keep one consistent plan and whereabouts for each rival.

**Possible developments** on each profile holds optional suggestions. **Related world notes** shows matching A-Life threads and news reports by name or alias. Copied profiles exclude both sections. A resolved lead can be retired without changing the character’s established status.

The model develops these during codex updates. Simulated possibilities are labelled separately in story context. No combat engine, encounter rolls or forced events run. Switching a system off filters its fields from new updates, the interface and prompts. Existing saved updates stay in the chat. Running an update again on the same reply replaces that reply's record.

## Model calls and storage

Cross-chat activation, character defaults, AI connection preferences and per-chat source selections live in your SillyTavern extension settings. Book contents are not copied into settings. Lorebook choices follow chat renames on hosts that emit the chat rename event. Group selections stay with the group chat as speakers change. Verify selections when upgrading older groups that previously saved settings against a speaker. Calls can incur charges. The tracker skips greetings on receipt, hidden messages, explicit OOC exchanges and WBU writing-assistant blocks. It can use scene details from simple and fancy Director's Notes. Check model-written entries for mistakes.

Full updates are stored in `message.extra.wbu_codex` and the current swipe. Standalone reports use `message.extra.wbu_hud` on the corresponding message and swipe. Refreshing the HUD alone leaves the codex record intact. The extension rebuilds from matching reply text after edits, swipes and deletions. **Update** can refresh the latest edited reply. Manual changes are stored in `message.extra.wbu_director` and the active swipe. Starting entries and per-chat switches live in `chatMetadata.wbu_codex`. The extension leaves character cards, World Info and preset files untouched.

If an update fails, check the status above the chat box, verify your connection supports JSON replies and use **Retry**. A missing connection profile must be reselected. The companion rolls back message changes when SillyTavern reports a save failure to it. Some versions report server errors only in SillyTavern. If you see a host save error, check your connection and verify the chat saved before closing it.

## Development

Run `npm test` with Node.js 22 or newer. The extension uses native ES modules and has no npm dependencies.

The tracker, replay cache, name matching, ranking and codex interface draw on [VOHAD Companion](https://github.com/deiomo/VOHADCompanion) and [Momentum Companion](https://github.com/deiomo/MomentumCompanion) by deiomo. See [Writer's Block Unlimited](https://github.com/deiomo/Writer-s-Block-Unlimited) for the preset.
