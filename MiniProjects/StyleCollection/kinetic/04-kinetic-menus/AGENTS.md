# 04-K · Kinetic menus

## Scope and handoff

- Stay in this directory. These are standalone static pages. Keep paths relative and support opening the gallery directly from disk.
- Follow the website instructions. No production build, browser subagents, or portfolio card edits. The user judges the motion in the browser.
- Preserve existing studies when working on another one. Read the relevant renderer and its controls before editing. Treat a screenshot as evidence about the rendered result.
- Report what changed, which checks ran, and what remains visually unverified. A numerical pass cannot establish that motion feels good.

## Where things live

| File | Responsibility |
| --- | --- |
| `index.html` | Scrollable gallery, card links, cover images and live previews |
| `void/` | Original Void encounters in `index.html` and gallery art in `cover.svg` |
| `koi/` | Pond, fish and lily simulation |
| `crane/` | Flight routes, crane and landscape |

Keep one folder per style. Each has its own `index.html` with local styles and a return link to `../index.html`. Koi and Crane each use a local `menu.js` for controls and `renderer.js` for drawing. The root contains only the gallery and this guide.

For a new study, add a row to the gallery's `cards` array with title, caption, relative entry URL and local cover image. For a live preview, load its renderer script and pass null for the cover and the renderer function as the fifth value. Keep renderer names unique across previews. Pause previews on blur or pointer exit and respect reduced motion.

## Design the interaction first

Sketch a short sequence for each choice. Where is the subject at rest? What does it do on selection? What does the camera reveal? Where do the controls land? What happens when the user leaves halfway through? Distinct choices should change an observable event, composition, or environmental response. A new study should have its own typography, layout, rhythm, and interaction.

- Void grabs the interface. The creature pulls, cuts and releases the actual menu pieces.
- Koi swims along a path. Its segmented turns and shimmering scales, including at the suspended apex, are intentional. Back releases the fish into the forward half of its jump.
- Crane glides while the lens makes the larger moves. Previous wingtip positions describe the wake. The water remembers where each feather touched.

For a different object, choose its own physical constraint. A rooted tree might flex from trunk to branches, carrying labels on its tips. A falling pane might separate into independently tumbling choices that retain their momentum. Prototype one complete interaction and its exit before multiplying scenes.

## Build a continuous scene

1. **Separate input, simulation, camera and drawing.** Input sets a destination. One animation loop advances time and renders. Track selected item, active action, physical pose and camera pose separately. Keep the renderer independent of DOM focus.
2. **Pick coordinates and units.** Define the ground or water plane, forward axis, scale, and time units. Put the subject, contacts, scenery, and environmental effects in a common space. Project into screen coordinates once. Use screen space for controls that must stay readable.
3. **Give the subject a path and joints.** Sample flexible bodies at fixed distances along the path. Attach fins, feathers and effects to the same animated points used to draw them. Keep movement independent of frame rate. Bound time steps after tab suspension.
4. **Make the camera an independent actor.** Move the eye and aim separately. Include near, middle and distant landmarks so parallax communicates the move. Keep a fixed subject pose when the user is inspecting it. Check clearance against terrain and the full articulated silhouette, including wings and tail.
5. **Preserve motion on interruption.** Retarget from the current position and velocity. Carry bank, pitch, zoom and secondary offsets through the handoff. Use the shortest angular path where appropriate. Avoid resetting the frame clock, replacing the whole backdrop, or snapping to a preset on hover. Give Back a physically plausible outcome.
6. **Derive secondary motion from contact.** Test the actual mesh or joint against the surface. Record impacts in world space and let them decay there. Reproject past positions for trails. Derive reflections from the current geometry, eye and surface. Check the effect from the opposite camera angle.
7. **Let the environment respond.** Keep anchors separate from movable parts. Use bounded drift and contact constraints for floating objects. Resolve overlaps during the return as well as the initial push. Keep nearby offscreen neighbours simulated. Use stable world seeds and fade distant objects before dropping their geometry. Avoid visible cutoffs at row boundaries.
8. **Keep the menu usable.** Use semantic buttons, readable contrast, visible keyboard focus, and reliable pointer and touch targets. Keep hover targets stable while labels move. Support arrow keys, Enter, Escape, reduced motion, and a return to the gallery. Keep selection visible at rest and during rapid input. Test small portrait and wide layouts.

## Checks before handoff

- Run `node --check` on changed standalone scripts and `git diff --check -- .` here. Check inline scripts separately if touched.
- For motion changes, exercise the renderer with a controlled clock and a mock draw target. Check finite coordinates, depth and framing, rapid retargets, early exits, repeated selections, and reduced motion. Try different frame intervals. Inspect both directions of travel.
- Test the mechanism behind the reported defect. Examples include comparing camera position and velocity immediately before and after input, measuring pad separation, and recording the time and world position of a wingtip crossing.
- For shader work, distinguish JavaScript syntax, geometry tests, shader compilation and actual visual inspection. Document any untested layer. Keep temporary probes out of the shipped page.
- Give the user a short path to the most informative interaction. Preserve intentional quirks they like. If a fix repeatedly needs exceptions, reconsider the coordinate system, ownership of state or event timing before adding another correction.
