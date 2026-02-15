export interface MetricsPayload {
  activeSubs: number;
  mrrCents: number;
  updatedAt: string;
}

type Listener = (data: MetricsPayload) => void;

class MetricsPubSub {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  broadcast(data: MetricsPayload) {
    for (const listener of this.listeners) {
      listener(data);
    }
  }

  get clientCount() {
    return this.listeners.size;
  }
}

// Global singleton — survives HMR in dev via globalThis
const globalForPubSub = globalThis as unknown as {
  metricsPubSub?: MetricsPubSub;
};

export const metricsPubSub =
  globalForPubSub.metricsPubSub ?? new MetricsPubSub();

globalForPubSub.metricsPubSub = metricsPubSub;
