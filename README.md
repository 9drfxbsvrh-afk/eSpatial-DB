# eSpatial DB website source

This branch contains the full front-end code and home-page artwork of the 2026-11-28 website release (development commit `4ad2632`). The laboratory deployment supplies the full data directory. The public catalog is deployed from `main`.

[Open the public catalog](https://9drfxbsvrh-afk.github.io/eSpatial-DB/)

## Nginx deployment

The full release is a static website. Embed [the location configuration](deploy/nginx/espatial-db.conf) in the target HTTPS server block. It serves `/eSpatial-DB/` from `/srv/espatial-db/current/`. The web server needs read access to this directory.

Copy the runtime files from an immutable full release into a new release directory. Set `release` to the full release path and `target` to the new directory. The data and assets in the laboratory release may be symbolic links to earlier releases. The copy follows those links so the destination is self-contained.

```sh
mkdir "$target" &&
rsync -rtL "$release/index.html" "$release/"*.css "$release/"*.js \
    "$release/assets" "$release/data" "$target/"
```

Point `/srv/espatial-db/current` at the completed release. Check the host configuration with `nginx -t` before the administrator reloads it. When using a container, mount the completed release read-only at `/srv/espatial-db/current`.

Open Browse and select GSM6758285. Compare the P22 Nrn1 RNA and enhancer maps, the published enhancer–gene search, and the compressed CSV downloads against the same local release.
