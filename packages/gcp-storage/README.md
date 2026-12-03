# @isox-sh/gcp-storage

Synchronize local directories to a Google Cloud Storage bucket with Isox. Install and authenticate the Google Cloud CLI, then install the plugin in your Isox workspace.

```sh
pnpm add -D @isox-sh/gcp-storage@alpha
```

Add an upload target to your project's `project.json`.

```json
{
  "name": "site",
  "targets": {
    "upload": {
      "executor": "@isox-sh/gcp-storage:upload",
      "options": {
        "bucket": "example-site-assets",
        "directory": "dist/apps/site",
        "gzip": true
      }
    }
  }
}
```

Run `pnpm isox upload site` after building the site, or add `"dependsOn": ["build"]` to the upload target if the project defines a build target. Source paths are relative to the workspace root unless absolute. The executor copies new and changed files recursively and preserves extra objects already in the bucket.

Use `directories` in place of `directory` to configure multiple uploads. Each entry uses `localPath:bucketPrefix`. Specify `/` for the bucket root.

```json
{
  "bucket": "example-site-assets",
  "directories": ["dist/apps/site:/", "dist/apps/docs:/docs"],
  "gzip": true,
  "gzipExtensions": "html,css,js,svg"
}
```

With `gzip` enabled, the Google Cloud CLI compresses `js`, `css`, and `html` files in transit by default. Use `gzipExtensions` to override that list. Objects are stored uncompressed. [Google Cloud CLI reference](https://docs.cloud.google.com/sdk/gcloud/reference/storage/rsync)
