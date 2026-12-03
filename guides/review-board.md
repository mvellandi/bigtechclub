# Review board

The review board compares design variants of one app on the same route and records review changes for a coding agent. It is a development tool. It is not part of the production build.

## Choose how to request a change

- **Review board controls.** Use a T3 browser annotation on the control itself, such as a toolbar button or an inspector field.
- **Variant appearance or behavior.** Select the element inside the preview frame. Record the change or add a note. Submit the variant's change set when it is ready for an agent.

## Use the board

1. Start the development server with `npm run dev`. Open the launcher and choose **Review board**. The board URL keeps the app, variants, width, route, and scenario.
2. Navigate in any preview. Variants with the same route ID follow. A variant on standby receives no navigation, selection, or changes:
   - "has no page for this route": the variant has no route with that ID.
   - "has no record for this page": the variant has the route, but its page shows a not-found state.
3. Choose **Select element** (Cmd+Shift+C on macOS, Ctrl+Shift+C elsewhere; Escape ends it) and click an element. The keys also work while focus is in a preview. In Chrome, the browser can take Cmd+Shift+C for its developer tools; then use the button. The board selects the exact element under the pointer. While **Select element** is on, the page does not react to the pointer, so the inspector shows the element's normal state, not its hover, focus or pressed state. Use the breadcrumb above the inspector to select a parent element.
   - **More variants:** the variant icons sit with the other scope icons. **This variant** keeps the first selected variant. **All variants** selects the matching element in every other focused preview. While an element is selected, the caption of each other preview says "click to select here too"; a click anywhere in that preview adds its matching element, and a second click removes it. The matching element has the same structure and the same text, else it is the one element with the same text (Reading Room shows the Book intro in another structure), else it has the same structure. A preview without a match says "no matching element". **All variants** has two pressed looks. Some variants (a click in one other preview): the normal pressed look, with a light blue icon on hover; a click selects all. All variants: a blue button with a dark gray icon. The inspector shows the values of the first selected element. Each edit, note, text and **Request change** applies to every selected variant, with each variant's own value as "before". A newly selected variant gets the current text draft. **Request change** submits one request per variant. A new selection, a breadcrumb choice, or a route change that a variant does not follow removes the other variants. Escape clears the selection.
4. Set the **Scope** before you edit:
   - **Variant:** the selected variants.
   - **Elements:** inside a repeated element, such as a member card, choose this instance only or the same element in every instance.
   - **Widths:** all widths or one width range.
   - **State:** for an element with its own state styles, choose **Base** or a state. Edits then change only that state's values. A state change appears with the state name in **Changes** and **Requests**.
     - **Hover:** the pointer is over the element.
     - **Focus:** keyboard focus, for an element that can take focus. The selection outline is hidden, so the element's own focus ring shows. The layered panel adds a **Focus ring** section.
     - **Pressed:** the pointer presses the element. The element also shows its hover styles.
   - **Component state:** some elements show only in a component state, for example in the **Archive** tab of the live program page. Open the state in the preview with the mouse or keyboard, then select the element. The inspector shows "Shows in Archive tab". When you open the change later, the board opens the tab first. Each state is declared once per route in `src/club-web/state-actions.ts`, with names from the page's own tab definitions, so a renamed tab keeps its state. An element in a state without a declaration shows a warning, because an agent cannot reproduce it.
5. **Text:** an element with exactly one text of its own, such as a heading, a button label, or a tab label, shows a **Text** area. An edit makes one draft per selected variant and shows at once in those previews, at every width. The inspector only edits. **Changes → Text** groups drafts with the same text and new value, asks the queue where the text is, and shows the default handling in one line:
   - The text is in each variant's own files: **Save text** edits them.
   - The text is in a shared file (outside every variant directory), and every variant that shows it is selected: **Save text** makes one edit to the shared file.
   - The text is in a shared file, and only some of those variants are selected: **Save text** adds the copy key with the new text to each selected variant's `copy.ts` when the text comes from `src/pages/copy.ts`; otherwise the default is **Request change** (an agent). **Edit the shared file instead** names the other variants that it also changes.
   - The text is not exactly one string literal under `src/` (outside `src/workspace/`): **Request change**.

   **Save text** makes one text batch for the group. The queue applies the edit in its own worktree, without an agent, and the drafts stay visible. Under **Requests → Batches**, **Verify and commit** commits the change to the current `main` with `Job` and `Scope` lines; **Reject** discards it. Other commits and uncommitted edits do not block Verify unless they touch the same files or the batch's scope: then the batch is stale, and **Apply again** makes a new revision. An uncommitted edit to the same file keeps the batch uncommitted until the edit is gone. Text drafts are not in the per-variant change sets.

   **Compare** on a batch shows two panes of one variant: the accepted `main` and the candidate, with drafts off. **Variant** chooses the variant. The candidate runs in its own dev server, behind `/__candidate/<batch>/` on the board's server. Only one candidate runs at a time. **Verify and commit**, **Reject**, **Withdraw**, and ✕ close the comparison. Candidate panes are for trusted local candidates only: a candidate page has the board's origin, so it can call the queue.
6. Edit values in the inspector. Each edit becomes a change at once. A changed row has a reset button. Use **Note** for a change that the properties cannot express. **Request change** saves the note and submits every change to the selected element, without a separate **Submit change set**.
7. The **Changes** list collects all changes per variant, across pages. The list survives a reload of the board. Choose a change to open its page and select its element. Clear **Show changes in previews** to compare with the source.
8. Use **Panel design** above the inspector to compare inspector designs. **Field list** is the default. **Layered panel** is a design exercise: **Layer** 0 is an empty panel, and each higher layer adds one section. The board URL keeps the design and layer as `inspector` and `layer`, for example `/review/?variants=pocket-atlas,field-quest&width=390&inspector=layered&layer=2`. Both designs record the same changes.
9. Choose **Submit change set** in the variant's **Changes** group to authorize an agent to apply the saved changes. The queue captures a copy of the changes at submission. The result appears below the **Changes** list. The submitted changes then leave the list and appear under **Requests**. A change recorded on an earlier commit can be submitted while the checkout includes that commit. The queue makes one request per variant and kind of change: text, style, or note. Each kind has its own procedure and model (`agents.json` in the private plans). When more than one variant has changes, **Submit all** submits them all. Use **Copy change set** or **Download** if you need to give the set to an agent separately.
10. A submitted request waits in the queue. The agent does not start yet. **Requests** shows how many requests wait. **Send to agent** puts all of them into **Batches**: one batch per app, kind, and write scope. A style or note batch may change only its variant's directory. A text batch may also change shared files. Collect the changes you want, then send them once.
11. An agent claims a batch and changes files only in a worktree that the queue makes for it. It never changes the main checkout and commits nothing. While the batch is **applying**, **Watch** shows the agent's worktree next to `main`: each file it saves shows at once. When the agent reports, the queue freezes the worktree as the candidate, and the pane switches to it.
12. A batch that is **ready to verify** works like a text batch: **Compare**, then **Verify and commit** or **Reject**. The commit names each request in a `Review-Request` line. **Send again** makes a new revision of a blocked, stale, or failed batch. **Withdraw** closes a batch.
13. A variant batch that needs a change outside its variant is **blocked** and names the shared file. **Request shared change** submits a note request with the `shared` scope. Send it to the agent and verify it, then choose **Send again** on the blocked batch.
14. A request in a batch shows the batch status. After the batch is rejected or withdrawn, **Edit and resubmit** on the request puts its changes back in **Changes**. **Withdraw** on a queued request closes it. Closed batches and requests move to the collapsed **History** section. The development server sends each queue change to the board, so the status updates without a reload.

The change set format is version 4. It is defined in `src/workspace/review/change-set.ts`. The development iframe bridge supplies the Effect UI component name and instance path. The `file` and `line` fields are `null`.

Each change also records `element.state`, the state of the owning component instance when the reviewer selected the element:

- `model` and `props`: the instance's Model and props, encoded with its Schemas.
- `entries`: the instance's message log entries in Wire format. `Story.fromLog(Component, entries, { path })` from `effect/ui/testing` replays them to that state, so an agent can reproduce it in a Story or Scene test.
- `session` and `seq`: the preview frame's DevTools session and its latest log entry at selection. While that session is open, the `@effect/ui-devtools` MCP tool `show_entry` paints the preview as the reviewer saw it. `resume` returns to the live page.

The inspector shows the log entry number, the Model, and the props of the selected element's instance.

## Known limits

- The board works only with development servers on the same origin.
- A change records one variant. An edit with more selected variants records one change per variant. A fix for a shared component needs a note that names the other variants.
- A variant joins the selection only when its preview has an element with the same selector on the same page. An element in a closed component state, such as another tab, is not found: open the state in that preview first, before you select the element.
- Draft changes stay in this browser. Submitted requests stay in the local queue for this checkout.
- An element without a review ID is identified by its child path from the nearest review ID, `main`, or `body`. A structural source change can break that path. The board reports when it cannot find the element of a change.
- The inspector edits a fixed set of longhand CSS properties and an element's own text. Notes cover structure and behavior. **Save text** is the only edit that the queue writes to source, and only through a text batch that the reviewer verifies.
- Focus compares route IDs. A page must mark a missing record with `data-review-id="not-found"`, or its variant stays in focus and shows its own not-found page.
- Only navigation that follows pointer or keyboard input in a preview leads the other variants. Redirects and navigation that the board sends do not.
- The inspector displays the owning Effect UI instance path, for example `/ClubWeb/DirectoryPage[]/MemberCard[mina-rao]`.
- `show_entry` works only while the review session that recorded a change is open. After a reload, use `Story.fromLog` with the exported entries.
- `element.state` keeps at most 100 log entries of one instance, from a `Mounted` or `Update` entry. Encoded values larger than 16 KB are placeholders, which `Story.fromLog` cannot decode.
- Changes stored by an earlier change set version do not load. Export them before you update the board.

## Agent notification

The development server can start an agent turn when the reviewer chooses **Send to agent**. Put a webhook URL in `webhook-url` in the checkout's queue directory, `~/.local/state/bigtechclub/review-queue/<sha256 of the checkout path>/`. Use `https`, or `http` on a loopback address such as the local T3 server. Set the file mode to `600`. The server sends only `{ "event": "review-request", "count" }`, once per **Send to agent**, with the number of new batches. The agent reads the queued batches with `npm run review:queue -- list`, claims one with `claimBatch`, and reports with `reportBatch` or `blockBatch`. Without the file, the server sends nothing.
