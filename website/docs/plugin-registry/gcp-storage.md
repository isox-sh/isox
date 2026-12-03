---
title: "Google Cloud Storage"
description: "Synchronize local build output to a Google Cloud Storage bucket."
icon: "bucket"
---

Use `@isox-sh/gcp-storage:upload` to synchronize one or more local directories
to an existing Cloud Storage bucket. Install and authenticate the
[Google Cloud CLI](https://docs.cloud.google.com/sdk/docs/install), then install
the plugin at the root of your [Isox workspace](/docs/getting-started).

```sh
npm install --save-dev @isox-sh/gcp-storage@alpha
```

## Upload a build

Merge the `upload` entry below into the existing `targets` in your `project.json`.
The `build` target in this example writes the site to `dist/apps/site`.

```json
{
  "targets": {
    "upload": {
      "executor": "@isox-sh/gcp-storage:upload",
      "dependsOn": [
        "build"
      ],
      "options": {
        "bucket": "example-site-assets",
        "directory": "dist/apps/site",
        "gzip": true
      }
    }
  }
}
```

Run `npx isox upload site` for a project named `site`. The executor copies
new and changed files recursively and preserves extra objects already in the
bucket. The `bucket` option takes the bucket name, such as `example-site-assets`.

## Upload to multiple prefixes

Replace `directory` with `directories` to set multiple mappings. Write each
one as `localPath:bucketPrefix`, using `/` for the bucket root. Local paths
resolve from the workspace root unless they are absolute.

```json
{
  "bucket": "example-site-assets",
  "directories": ["dist/apps/site:/", "dist/apps/docs:/docs"],
  "gzip": true,
  "gzipExtensions": "html,css,js,svg"
}
```

With `gzip: true`, `gcloud` compresses matching files in transit. By default
the extensions are `js`, `css`, and `html`. Cloud Storage stores the objects uncompressed.

See the [package README](https://github.com/isox-sh/isox/tree/main/packages/gcp-storage)
and the [gcloud storage rsync reference](https://docs.cloud.google.com/sdk/gcloud/reference/storage/rsync).
