"""Rebuild the Singapore dispatch graph from the checked-in OSM basemap and shift catalog."""
import heapq
import json
import math
import subprocess
from collections import defaultdict
from pathlib import Path

root = Path(__file__).resolve().parents[1]
catalog = json.loads(subprocess.check_output([
    "node", "--experimental-strip-types", "--input-type=module", "-e",
    """import {defaultFleet, defaultScenarios} from './src/content/singapore.ts';
       import {mapCoordinate} from './src/map/projection.ts';
       console.log(JSON.stringify([...defaultFleet.map(u => u.position),
         ...defaultScenarios.map(s => s.truth.location.position)].map(mapCoordinate)));"""
], cwd=root))
roads = defaultdict(dict)
features = json.loads((root / "public/maps/singapore.geojson").read_text())["features"]
for feature in features:
    geometry = feature["geometry"]
    if geometry["type"] != "MultiLineString":
        continue
    for line in geometry["coordinates"]:
        for a, b in zip(map(tuple, line), map(tuple, line[1:])):
            if a != b:
                cost = math.dist(a, b)
                roads[a][b] = roads[b][a] = cost

# Restrict snapping to roads reachable from every station on the main island.
unseen = set(roads)
main = set()
while unseen:
    queue = [unseen.pop()]
    component = set(queue)
    while queue:
        for point in roads[queue.pop()]:
            if point in unseen:
                unseen.remove(point)
                component.add(point)
                queue.append(point)
    if len(component) > len(main):
        main = component

anchors = {min(main, key=lambda v: (math.dist(v, pos), v)) for pos in catalog}
edges = set()
for start in sorted(anchors):
    costs = {start: 0}
    previous = {}
    queue = [(0, start)]
    pending = anchors - {start}
    while pending:
        cost, point = heapq.heappop(queue)
        if cost != costs[point]:
            continue
        if point in pending:
            pending.remove(point)
            cursor = point
            while cursor != start:
                parent = previous[cursor]
                edges.add(tuple(sorted((parent, cursor))))
                cursor = parent
        for neighbor, length in roads[point].items():
            new = cost + length
            if new < costs.get(neighbor, math.inf):
                costs[neighbor] = new
                previous[neighbor] = point
                heapq.heappush(queue, (new, neighbor))

vertices = sorted({point for edge in edges for point in edge})
index = {point: i for i, point in enumerate(vertices)}
data = {"nodes": vertices, "edges": [[index[a], index[b]] for a, b in sorted(edges)]}
(root / "src/content/dispatch-roads.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
print(f"{len(anchors)} access points, {len(vertices)} road vertices, {len(edges)} segments")
