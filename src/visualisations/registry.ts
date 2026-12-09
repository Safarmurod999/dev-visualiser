import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

/** Katalogdagi id → vizualizatsiya komponenti (lazy yuklanadi, alohida chunk). */
export const VISUALISATION_COMPONENTS: Partial<Record<string, LazyExoticComponent<ComponentType>>> = {
  'queue-demo': lazy(() => import('./queue-demo/QueueDemo')),
  kafka: lazy(() => import('./kafka/view/KafkaView')),
  'js-stepper': lazy(() => import('./js-stepper/JsStepper')),
  'code-graph': lazy(() => import('./code-graph/CodeGraph')),
  'event-loop': lazy(() => import('./event-loop/EventLoopView')),
  rabbitmq: lazy(() => import('./rabbitmq/view/RabbitView')),
  redis: lazy(() => import('./redis/view/RedisView')),
  'load-balancer': lazy(() => import('./load-balancer/view/LoadBalancerView')),
  resilience: lazy(() => import('./resilience/view/ResilienceView')),
  'rate-limiter': lazy(() => import('./rate-limiter/view/RateLimiterView')),
  'postgres-tx': lazy(() => import('./postgres-tx/view/PgView')),
  btree: lazy(() => import('./btree/view/BtView')),
  replication: lazy(() => import('./replication/view/ReplicationView')),
  sharding: lazy(() => import('./sharding/view/ShardingView')),
  raft: lazy(() => import('./raft/view/RaftView')),
  http: lazy(() => import('./http/view/HttpView')),
  dns: lazy(() => import('./dns/view/DnsView')),
  cdn: lazy(() => import('./cdn/view/CdnView')),
  docker: lazy(() => import('./docker/view/DockerView')),
  kubernetes: lazy(() => import('./kubernetes/view/K8sView')),
}
