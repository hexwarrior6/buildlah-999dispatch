# Singapore basemap

singapore.geojson contains OpenStreetMap data, © OpenStreetMap contributors, available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [Attribution](https://www.openstreetmap.org/copyright).

Copied from the 999-operator-sg prototype. Coast, water, parks and district labels originate from zoom-11 OpenFreeMap tiles (2026-11-22 planet build, OpenMapTiles schema). Roads originate from the BBBike Singapore extract downloaded on 2026-11-28.

The dispatch road graph in `src/content/dispatch-roads.json` is derived from the same OSM data under ODbL 1.0. Rebuild it with `python3 scripts/build-dispatch-roads.py` after changing the map or shift locations. Edges model two-way travel for the simulation.
