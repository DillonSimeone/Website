# Extending the world

Use `?seed=office&perf=1` to repeat a layout. The default seed is `backrooms`. Seeded channels cover architecture and prop placement. Texture grain, live waves and the edit journal are separate. The encounter roll is reserved for the pacing director. Changing prop rolls should leave the graph intact.

## Planning before meshes

1. WorldManager.selectBiome keeps a Level 0 spawn neighborhood. Other levels use seeded two-by-two biome blocks. Add a stable ID in src/world/biomes, register it in WorldManager and supply the material, light and drop methods used in roomTemplates.js. Set a restoration policy in seams.js.
2. seed.js computes a four-by-four region graph on demand, including negative coordinates. Every non-root cell joins its west or north parent. Each region edge has one guaranteed gate and a 14% chance per remaining cell of another. Internal optional edges roll at 28%. Only north and west walls are built. The east half of a two-room gallery owns the widened west opening at local (2,2).
3. layout.js plans an eight-by-eight grid of 1.5 m cells. Each region has one flight per floor boundary. Floor 0 leads up at local (3,1). Other flights use a seeded column on row 1 for even lower floors and row 3 for odd ones. Landings never double as the next flight. The lobby stays clear. Eligible offices roll 32% conference rooms. Other offices and storage rooms use two levels of binary space partitioning. Pool basins and colonnades share the same shell. Dim rooms roll at 18%. Inversions add hanging steps and ceiling chairs in eligible rooms at 1.8% plus 3.2 percentage points per level of absolute depth, capped at 32%.
4. Give each planned piece an origin and full occupied width and depth in cells. The conference group reserves 3 by 4.5 m for the table and four seats, with two orientations. Flood-fill both cells of each doorway from the center after placement. Retry with deterministic channels up to three times, then leave the interior open. This checks cell routes. Test actual actor clearance when introducing oversized assets.
5. RoomTemplates.generate builds the common envelope, perimeter and planned pieces. Reuse shared geometry and materials. Register destructibles in chunk.objects, fixtures in lights and solids in collidables with world-space userData.bbox. Instanced proxies need worldObject. Complete assembly before rebuildLocalDestructibles. Keep shared factories stateless.

## Shared slabs and navigation

Use elevation(cy), stratum(worldY) and baseline(worldY) from layout.js everywhere. Elevation is the floor tile center. The next datum is the room height plus 0.23 m. The 8 cm ceiling or fixture touches 14 cm of backing beneath a 10 cm tile. Basin tiles are 2 cm thick with the same underside, giving an 8 cm recess. Floor 0 rises to 3.43 m and the first basement starts at −4.43 m. Utility rooms above use 2.5 m room height for actor clearance.

The lower chunk owns each flight. Alternating lanes cut matching ceiling and floor openings. Players walk physical treads. Enemies and rovers transfer at landings. A broken tread disables both directions. Elsewhere a drop needs the tile, backing and ceiling or fixture removed. Players can use jump pads or scaffolding for ascent. See [navigation.md](navigation.md) for traversal validation.

## Edits and streaming

WorldManager.removeObject records destroyed generated objects by seed, biome, chunk, type and world position. Keep these identities unique. The journal replays before collision indexing. Level 0, industrial and subbasement edits last for the run. Crawlspaces can restore after 90 seconds and Poolrooms after 180 seconds of elapsed browser time. Restoration waits for a reload with no nearby player, enemy or rover. Each side of a slab follows its owning biome. Partial damage and page reloads are outside the journal.

Register standalone solids in extraCollidables and collisions.add. Remove through WorldManager.removeObject. Reindex moving boxes after removing them at the old position. Consume collision queries immediately because the result array is borrowed.

Run `node --test tests/*.test.mjs` with Node 24. Include negative coordinates, both generation orders, stable IDs, destruction, actor clearance and reloads. Check real rendering, mining, drops, radar and frame pacing separately.
