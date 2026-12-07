---
title: "React Email"
description: "Scaffold and preview React Email templates, then export HTML or plain text."
icon: "envelope"
---

Use `@isox-sh/react-email` to preview email templates and export them as
static files from an [Isox workspace](/docs/getting-started).

## Scaffold a template project

```sh
npm install --save-dev @isox-sh/react-email@alpha
npx isox init @isox-sh/react-email apps/emails
npm install
npx isox serve emails --port=3333
```

Open `http://localhost:3333` to preview the starter template at
`apps/emails/src/emails/welcome.tsx`. The initializer adds React Email 6 and
its React dependencies to the workspace. Run `npx isox export emails` to write
HTML files to `dist/apps/emails`.

## Use existing templates

Install `@isox-sh/react-email` at the workspace root. Install
`react-email`, `react`, and `react-dom` in the project or workspace. For preview
with React Email 6, also install `@react-email/ui` at the same version as
`react-email`. Add the `serve` and `export` targets below to your `project.json`.

```json
{
  "name": "emails",
  "targets": {
    "serve": {
      "executor": "@isox-sh/react-email:serve",
      "options": { "directory": "src/emails", "port": 3333 }
    },
    "export": {
      "executor": "@isox-sh/react-email:export",
      "options": { "directory": "src/emails", "outputPath": "dist/emails" }
    }
  }
}
```

`directory` resolves from the project directory and defaults to `sourceRoot`
or `emails`. The default preview port is 3000. Export requires `outputPath`,
which resolves from the workspace root. Choose a directory dedicated to exports
because React Email replaces it on each run. Set `plainText: true` for `.txt`
files or `pretty: true` to format the default HTML.

See the [package README](https://github.com/isox-sh/isox/tree/main/packages/react-email).
