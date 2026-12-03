import * as gcp from '@pulumi/gcp'
import * as pulumi from '@pulumi/pulumi'

import { GCP_PROJECT_ID } from './config'
import { iamRoles } from './iam-roles'
import { ServiceAccountResource } from './resources/service-account.resource'

export interface GithubRepositoryIdentity {
  repo: string
  sa: ServiceAccountResource
}

/**
 * Creates one GitHub identity provider for the listed `owner/repo` repositories.
 * String entries use the shared service account, which giveSaRoles can configure.
 * Object entries use the supplied service account and its own roles.
 */
export function createGithubIdentityProvider(
  repos: readonly (string | GithubRepositoryIdentity)[],
  giveSaRoles?: (sa: ServiceAccountResource) => void
): pulumi.Output<string> {
  if (repos.length === 0) {
    throw new Error('Provide at least one GitHub repository in owner/repo form.')
  }

  const repositoryNames = repos.map((entry) => typeof entry === 'string' ? entry : entry.repo)
  if (new Set(repositoryNames.map((repo) => repo.toLowerCase())).size !== repositoryNames.length) {
    throw new Error('GitHub repositories in the identity provider must be unique.')
  }

  const githubPool = new gcp.iam.WorkloadIdentityPool('github-pool', {
    project: GCP_PROJECT_ID,
    displayName: 'Github Pool',
    workloadIdentityPoolId: 'github-pool'
  }, {
    protect: true
  })

  const githubPoolProvider = new gcp.iam.WorkloadIdentityPoolProvider('github-provider', {
    project: GCP_PROJECT_ID,
    displayName: 'Github Pool',
    workloadIdentityPoolId: githubPool.workloadIdentityPoolId,
    workloadIdentityPoolProviderId: 'github-provider',
    oidc: {
      issuerUri: 'https://token.actions.githubusercontent.com'
    },
    attributeCondition: `assertion.repository in ${JSON.stringify(repositoryNames)}`,
    attributeMapping: {
      'google.subject': 'assertion.sub',
      'attribute.aud': 'assertion.aud',
      'attribute.actor': 'assertion.actor',
      'attribute.repository': 'assertion.repository'
    }
  }, {
    protect: true
  })

  const grantRepositoryAccess = (repo: string, sa: ServiceAccountResource) => {
    new gcp.serviceaccount.IAMMember(`workload-identity-user-${repo}`, {
      serviceAccountId: sa.id,
      role: iamRoles.iam.workloadIdentityUser,
      member: pulumi.interpolate`principalSet://iam.googleapis.com/${githubPool.name}/attribute.repository/${repo}`
    })
  }

  const sharedRepos = repos.filter((entry) => typeof entry === 'string')

  if (sharedRepos.length > 0) {
    const sharedAccount = new ServiceAccountResource('github-ci', 'Github', { protect: true })

    giveSaRoles?.(sharedAccount)

    for (const repo of sharedRepos) {
      grantRepositoryAccess(repo, sharedAccount)
    }
  }

  for (const entry of repos) {
    if (typeof entry !== 'string') {
      grantRepositoryAccess(entry.repo, entry.sa)
    }
  }

  return githubPoolProvider.name
}
