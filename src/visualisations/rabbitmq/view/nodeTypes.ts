import { ConsumerNode, DlqNode, ExchangeNode, ProducerNode, QueueNode } from './nodes'

export const rabbitNodeTypes = { producer: ProducerNode, exchange: ExchangeNode, queue: QueueNode, consumer: ConsumerNode, dlq: DlqNode }
