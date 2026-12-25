# Municipality ARS and SLZ area keys

[Issue 345 and the December investigation](https://github.com/StrategieLukas/stadt-land-klima/issues/345#issuecomment-7855171499) concern the official regional key (ARS) for municipalities whose boundary coincides with another administrative unit. Preserve the leading zeroes of each 12-digit code.

## Why the keys differ

The [SLZ main importer](https://github.com/jakobkrieger/stadt-land-zahl/blob/682ff093ab8943e89f7d89fb0255da08c623f21b/data_sources/tasks/vg250.py#L345-L385) groups land records from the same download by geometry. Despite the comment about the highest administrative level, ascending ADE and `first()` select the lowest number. The [integrate-overpass-api catalogue](https://github.com/jakobkrieger/stadt-land-zahl/blob/d6965d161b1ac7d05cc8aa5260b471f7f4271430/src/apps/data_sources/vg250/catalog.py#L22-L68) explicitly selects the lowest ADE, then OBJID. This is the revision inspected on data2. [Area readers](https://github.com/jakobkrieger/stadt-land-zahl/blob/d6965d161b1ac7d05cc8aa5260b471f7f4271430/src/apps/api/views.py) and [collection readers](https://github.com/jakobkrieger/stadt-land-zahl/blob/d6965d161b1ac7d05cc8aa5260b471f7f4271430/src/apps/api/collections_views.py#L192-L254) depend on the exact area identifier, including in versioned products.

A child lookup cannot recover an ADE6 row that SLZ has already folded into ADE5. The same name can also describe two different areas. These examples were checked through the public staging API on 25 December 2026.

| Area                             | SLZ directory and product ARS | Display and new municipality ARS |
| -------------------------------- | ----------------------------- | -------------------------------- |
| Nettetal                         | `051660016000`                | `051660016016`                   |
| Aachen                           | `053340002000`                | `053340002002`                   |
| Verwaltungsgemeinschaft Eberbach | `082265001000`                | unchanged                        |
| Eberbach                         | `082265001013`                | unchanged                        |
| Schönbrunn                       | `082265001081`                | unchanged                        |

For both Nettetal and Aachen, `/api/collections/climate-region-type/items/?area=…&limit=2` returned one feature with the matching directory `area_ars` and region Nordwesten. The municipality keys returned HTTP 404 through the same staging proxy.

The last two municipalities both belong to the association. Searching for the only same-name child would conflate the first municipality with the whole association.

## SLK contract and maintenance

- [The shared resolver](../src/frontend/shared/municipalityArs.ts) expands only the [verified pairs](../src/frontend/shared/municipalityArsData.ts). All other keys pass through unchanged. Search, maps, product requests, climate-region queries and area links use the SLZ key. The data page can display the precise key. Numeric and ARS-suffixed area links accept either form.
- Match existing municipality records and local groups under both keys. Retain the stored key for a join. Use the precise key for a new municipality or for enrichment of a missing key. Both spellings take one advisory lock before Directus checks both keys again inside the transaction. Multiple linked teams require manual reconciliation. Never use a matching name alone to infer an ARS alias.
- The snapshot covers the intersection of two VG250 editions. Six older pairs dropped out. There is no API guarantee that every SLZ product uses either exact edition. Recheck the upstream catalogue, address collisions and review added and removed pairs before refreshing. Do not automatically rewrite existing records or product snapshots.
- The durable SLZ change would expose a separate `municipality_ars` on list, search and detail responses from the highest ADE in the same source geometry group. Keep `ars` stable and support reverse lookup. Validate both directions against existing teams and each relevant product edition before retiring the SLK snapshot.

## Reproducing the lookup

Derived from VG250-EW, © [BKG](https://www.bkg.bund.de) (2026), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf). The transformation selects GF=4 land records, groups exact normalized geometries and retains only differing ADE5/ADE6 code pairs verified in both editions. The generated list stores the ADE6 code of each such pair. The zero suffix is applied only to these known pairs.

Extract `DE_VG250.gpkg` from the [2024 archive](https://daten.gdz.bkg.bund.de/produkte/vg/vg250-ew_ebenen_1231/2024/vg250-ew_12-31.utm32s.gpkg.ebenen.zip) and [31 December 2025 release](https://daten.gdz.bkg.bund.de/produkte/vg/vg250-ew_ebenen_1231/aktuell/vg250-ew_12-31.utm32s.gpkg.ebenen.zip) into separate directories. The current download moves as new releases appear. The checks below pin both extracted files. Save the snippet as `pairs.py` and use Python with Shapely 2.1.2. No geometry engine is needed in the application.

```python
import collections, hashlib, pathlib, shapely, sqlite3, sys

def read_pairs(path, digest):
    source = pathlib.Path(path).resolve()
    assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
    db = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    groups = collections.defaultdict(list)
    for layer in ("sta", "lan", "rbz", "krs", "vwg", "gem"):
        for blob, ade, ars in db.execute(f"SELECT geom, ADE, ARS_0 FROM vg250_{layer} WHERE GF=4"):
            # GeoPackage binary header and envelope precede WKB.
            offset = 8 + (0, 32, 48, 48, 64)[(blob[3] >> 1) & 7]
            shape = shapely.from_wkb(blob[offset:])
            assert not shape.is_empty
            groups[shapely.normalize(shape).wkb].append((ade, ars))
    pairs = []
    for rows in groups.values():
        if len(set(code for _, code in rows)) == 1:
            continue
        (coarse, area), (fine, town) = sorted(rows)
        assert (coarse, fine) == (5, 6) and area == town[:9] + "000"
        assert len(town) == 12 and town.isdigit()
        pairs.append((area, town))
    assert len(set(a for a, _ in pairs)) == len(pairs) == len(set(b for _, b in pairs))
    return set(pairs)

previous = read_pairs(sys.argv[1], "2c880a1d9b8c338e71248dbac05d9b060510314041231d5c64dc8c54a9e198e8")
current = read_pairs(sys.argv[2], "8a730f093d9e40c771d82be2e7fec1bcd3f28c9557b927e67efef0261afca11f")
pairs = previous & current
assert len(previous) == 3284 and len(pairs) == len(current) == 3278
print("// Derived from VG250-EW 2025-12-31, © BKG (2026) dl-de/by-2-0. See docs/MUNICIPALITY_ARS.md.")
print("// Only these exact ADE6 keys share a land geometry with their zero-padded ADE5 key.")
print("export const equivalentMunicipalities = `" + "\n".join(sorted(b for _, b in pairs)) + "`.split(\"\\n\");")
```

```sh
python3 pairs.py 2024/DE_VG250.gpkg 2025/DE_VG250.gpkg > pairs.ts
cmp pairs.ts src/frontend/shared/municipalityArsData.ts
```
