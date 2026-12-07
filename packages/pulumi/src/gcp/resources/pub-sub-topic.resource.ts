import * as gcp from '@pulumi/gcp'

import { GCP_PROJECT_ID } from '../config'
import { buildName, getFriendlyMemberName, getFriendlyName, getFriendlyRoleName } from '../naming'
import { BaseResource } from './base.resource'

import type * as pulumi from '@pulumi/pulumi'

export class PubSubTopicResource extends BaseResource {

  private readonly topic: gcp.pubsub.Topic

  constructor(
    private readonly topicName: string,
    private readonly opts: pulumi.ComponentResourceOptions = {},
    private readonly topicOpts: pulumi.ComponentResourceOptions = {}
  ) {
    super('pub-sub-topic-resource', getFriendlyName(topicName), {}, opts)

    this.topic = new gcp.pubsub.Topic(getFriendlyName(this.topicName), {
      name: this.topicName,
      project: GCP_PROJECT_ID
    }, {
      ...topicOpts,
      parent: this
    })
  }

  public addServiceAccount(member: string, role: string): PubSubTopicResource {
    this.createMember(
      `serviceAccount:${member}@${GCP_PROJECT_ID}.iam.gserviceaccount.com`,
      role
    )

    return this
  }

  public addMember(member: pulumi.Output<string>, role: string): PubSubTopicResource {
    member.apply((parsedMember) => {
      this.createMember(parsedMember, role)
    })

    return this
  }

  public create() {
    // Do nothing
  }

  private createMember(member: string, role: string, condition?: gcp.projects.IAMMemberArgs['condition']) {
    new gcp.pubsub.TopicIAMMember(buildName(this.topicName, getFriendlyRoleName(getFriendlyMemberName(member), role)), {
      project: GCP_PROJECT_ID,
      topic: this.topic.name,
      member,
      role,
      condition
    }, {
      parent: this.topic,
      protect: false
    })
  }

}
