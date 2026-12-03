# @isox-sh/pulumi

Run [Pulumi](https://www.pulumi.com/) from an Isox workspace. Install the Pulumi
CLI on `PATH` and add the plugin to the workspace root.

```sh
pnpm add -D @isox-sh/pulumi@alpha
pnpm exec isox init @isox-sh/pulumi infrastructure --provider=aws
```

Use `aws`, `azure`, or `gcp` for the provider, or omit the flag for the generic
TypeScript template. The initializer generates the Pulumi project and registers
all five Isox targets. In the generated directory, install the template
dependencies with `pulumi install`, log in to your selected backend, and create
or select a stack.

```sh
pnpm exec isox preview infrastructure --stack=staging
pnpm exec isox up infrastructure --stack=staging
pnpm exec isox refresh infrastructure --stack=staging --yes
pnpm exec isox import infrastructure --stack=staging \
  --target=aws:s3/bucket:Bucket --name=assets --id=existing-assets-bucket
pnpm exec isox config infrastructure --stack=staging --action=set \
  --name=aws:region --value=eu-west-1
```

For an existing Pulumi project, add targets to its `project.json`. Use
`@isox-sh/pulumi:preview` and the other executor names from the table. Every
executor uses the project directory by default. Set the `root` option to a
workspace-relative path when `Pulumi.yaml` is elsewhere.

| Executor | Options in addition to `root` and `stack` |
| --- | --- |
| `up` | `yes`, `skipPreview`, `suppressOutputs`, `json`, `debug` |
| `preview` | `expectNoChanges` |
| `refresh` | `yes`, `skipPreview` |
| `import` | Required `target` (resource type token), `name`, and `id`. Optional `parent` (URN or `name=URN`) and `yes`. |
| `config` | `action` defaults to `list` and also accepts `get`, `set`, `remove`, or `rm`. Use `name` to select a key and `path` for a nested key. Set takes `value` and optionally `secret`. List supports `showSecrets`. |

Set a secret interactively by passing `--action=set --name=my-key --secret` and
entering the value when Pulumi prompts.

Use JSON overrides to preserve empty or numeric-looking strings, such as
`--options='{"action":"set","name":"example","value":"0001"}'`.

## Google Cloud resources

Import the resource helpers from `@isox-sh/pulumi/gcp` in your Pulumi program.
Install the package and its Pulumi SDK peers in the project that runs the stack.

```sh
pnpm add @isox-sh/pulumi@alpha '@pulumi/gcp@^10.2.0' '@pulumi/pulumi@^3.142.0'
pulumi config set gcp:project my-project-id
pulumi config set gcpR:projectNumber 123456789012
```

```ts
import { BucketResource, GCP_PROJECT_ID, ServiceAccountResource } from '@isox-sh/pulumi/gcp'

const reader = new ServiceAccountResource('asset-reader')
const assets = new BucketResource(`${GCP_PROJECT_ID}-assets`, {
  location: 'EU',
  uniformBucketLevelAccess: true
}).addObjectViewer(reader.member)

export const bucketName = assets.name
```

The entry point includes buckets, Cloud DNS zones and records, IAM bindings,
members and custom roles, Pub/Sub topics, Cloud Tasks queues, Secret Manager
secrets, load balancers, serverless backends, and service accounts. It also
exports `createGithubIdentityProvider` for GitHub Actions workload identity and
the `apiServices`, `iamPermissions`, `iamRoles`, and `regions` constants.

The helpers retain the nx-extend class names, Pulumi resource names, and stack
configuration keys. For an existing stack, change imports from
`@nx-extend/pulumi/gcp` to `@isox-sh/pulumi/gcp`. The optional
`gcpR:defaultRegion` and `gcpR:defaultCronRegion` settings default to
`europe-west4` and `europe-west1`. Set config-backed secret values with
`pulumi config set --secret gcpR-secrets:<name>`.

### GitHub Actions service accounts

Pass `{ repo, sa }` entries to give each repository its own service account and
roles. The helper creates one workload identity provider for the whole list.

```ts
import { createGithubIdentityProvider, iamRoles, ServiceAccountResource } from '@isox-sh/pulumi/gcp'

const appCi = new ServiceAccountResource('app-ci').addRole(iamRoles.run.developer)
const infraCi = new ServiceAccountResource('infra-ci').addRole(iamRoles.compute.networkAdmin)

export const githubProvider = createGithubIdentityProvider([
  { repo: 'my-org/app', sa: appCi },
  { repo: 'my-org/infra', sa: infraCi }
])
```

You can mix object entries with `owner/repo` strings. String entries use the
shared `github-ci` account and the optional second argument configures its
additional roles. Each repository gets an individual IAM member grant. When
moving a repository to a dedicated account, update the workflow to use its new
service account email.

If a deployed stack still manages the old protected `workload-identity-user`
IAM binding, migrate it separately before applying the individual grants.
Deleting the old binding can revoke repository access until the grants are in
place. Removing the last string entry also requires unprotecting the shared
service account before Pulumi can delete it.
