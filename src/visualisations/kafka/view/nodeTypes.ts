import { BrokerNode, GroupNode, ProducerNode, TopicNode } from './nodes'

export const nodeTypes = {
  producer: ProducerNode,
  topic: TopicNode,
  consumerGroup: GroupNode,
  broker: BrokerNode,
}
