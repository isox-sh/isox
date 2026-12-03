# @isox-sh/react-email

Preview React Email templates and export them to HTML or plain text with Isox.

## Create a template project

```sh
pnpm add -Dw @isox-sh/react-email@alpha
pnpm isox init @isox-sh/react-email apps/emails
pnpm install
pnpm isox serve emails --port=3333
pnpm isox export emails
```

The initializer creates `apps/emails/src/emails/welcome.tsx` and configures the
`serve` and `export` targets. The starter template uses React Email 6. Export
writes to `dist/apps/emails` by default.

## Use an existing project

Install `react-email`, `react`, and `react-dom` in the project or workspace.
For preview with React Email 6, install `@react-email/ui` at the exact same
version as `react-email`. Add the targets to the project's `project.json`.

```json
{
  "name": "emails",
  "targets": {
    "serve": {
      "executor": "react-email:serve",
      "options": { "directory": "src/emails", "port": 3333 }
    },
    "export": {
      "executor": "react-email:export",
      "options": { "directory": "src/emails", "outputPath": "dist/emails", "pretty": true }
    }
  }
}
```

`directory` is relative to the project. It defaults to the project's `sourceRoot`
when provided, or to `emails` in the project directory. The default preview port
is `3000`.

`outputPath` is required for export and resolves from the workspace root. React
Email replaces the output directory on each run. Set `plainText` to produce
`.txt` files or `pretty` to format the default HTML output.
