import { INITIAL_ORDERS, SNAPSHOTS } from "./fixtures";
import type {
  CommunicationStatus,
  Cycle,
  DraftOrder,
  ExternalStatus,
  Order,
  PlatformGateway,
  Scenario,
  Snapshot,
} from "../types";

const cycleByScenario: Record<Scenario, Cycle> = {
  weekday: {
    submissionDate: "2026-11-19",
    targets: ["2026-11-20"],
    opensAt: "08:00",
    closesAt: "12:00",
    pumpingCount: 1,
    pumpingByDate: { "2026-11-20": 1 },
    volumeMode: "por_data",
    open: true,
  },
  friday: {
    submissionDate: "2026-11-20",
    targets: ["2026-11-21", "2026-11-22", "2026-11-23"],
    opensAt: "08:00",
    closesAt: "12:00",
    pumpingCount: 3,
    pumpingByDate: {
      "2026-11-21": 1, "2026-11-22": 1, "2026-11-23": 1,
    },
    volumeMode: "por_data",
    open: true,
  },
  closed: {
    submissionDate: "2026-11-19",
    targets: ["2026-11-20"],
    opensAt: "08:00",
    closesAt: "12:00",
    pumpingCount: 1,
    pumpingByDate: { "2026-11-20": 1 },
    volumeMode: "por_data",
    open: false,
  },
};

export class MockPlatformGateway implements PlatformGateway {
  private orders: Order[] = structuredClone(INITIAL_ORDERS);
  private scenario: Scenario = "weekday";
  private pumpingByDate: Record<string, number> = {
    "2026-11-21": 1, "2026-11-22": 1, "2026-11-23": 1,
  };
  private volumeMode: "por_data" | "total_periodo" = "por_data";

  getCycle(): Cycle {
    const cycle = cycleByScenario[this.scenario];
    if (this.scenario !== "friday") return cycle;
    const pumpingByDate = { ...this.pumpingByDate };
    return {
      ...cycle,
      targets: cycle.targets.filter((date) => pumpingByDate[date] > 0),
      pumpingCount: Object.values(pumpingByDate).reduce((sum, count) => sum + count, 0) as 1 | 2 | 3,
      pumpingByDate,
      volumeMode: this.volumeMode,
    };
  }
  getOrders(): Order[] {
    return this.orders;
  }
  getOrder(id: string): Order | undefined {
    return this.orders.find((order) => order.id === id);
  }
  getSnapshots(): Snapshot[] {
    return this.scenario === "friday"
      ? SNAPSHOTS.map((snapshot) =>
          snapshot.quality === "fresh"
            ? { ...snapshot, quality: "stale" }
            : snapshot,
        )
      : SNAPSHOTS;
  }
  setScenario(scenario: Scenario): void {
    this.scenario = scenario;
  }
  setDatePumping(date: string, count: 0 | 1 | 2 | 3): boolean {
    if (this.scenario !== "friday" || !(date in this.pumpingByDate)) return false;
    const next = { ...this.pumpingByDate, [date]: count };
    const total = Object.values(next).reduce((sum, value) => sum + value, 0);
    if (total < 1 || total > 3) return false;
    this.pumpingByDate = next;
    return true;
  }
  setVolumeMode(mode: "por_data" | "total_periodo"): void {
    if (this.scenario === "friday") this.volumeMode = mode;
  }

  submitOrder(draft: DraftOrder): Order {
    const sequence =
      46 + this.orders.filter((order) => order.id.startsWith("demo-")).length;
    const previous = this.orders.find(
      (order) => order.clientId === draft.clientId &&
        order.submittedAt.slice(0, 10) === this.getCycle().submissionDate,
    );
    const order: Order = {
      id: `demo-${sequence}`,
      protocol: `ENP-2026-${sequence}`,
      clientId: draft.clientId,
      clientName: "Distribuidora Aurora",
      author: draft.author,
      submittedAt: `${this.getCycle().submissionDate}T09:30:00-03:00`,
      version: previous ? previous.version + 1 : 1,
      replaces: previous?.protocol,
      status: "received",
      communication: "pending",
      external: "pending",
      exception: draft.exception,
      volumeMode: this.getCycle().volumeMode,
      lines: draft.lines.map((line) => ({ ...line, decided: null })),
    };
    this.orders = [order, ...this.orders];
    return order;
  }

  decideOrder(
    id: string,
    values: Record<string, number>,
    reason: string,
  ): Order {
    return this.update(id, (order) => ({
      ...order,
      status: "decided",
      decisionReason: reason,
      lines: order.lines.map((line) => ({
        ...line,
        decided: values[`${line.date}:${line.product}`] ?? line.requested,
      })),
    }));
  }
  setCommunication(id: string, status: CommunicationStatus): Order {
    return this.update(id, (order) => ({ ...order, communication: status }));
  }
  setExternal(id: string, status: ExternalStatus): Order {
    return this.update(id, (order) => ({ ...order, external: status }));
  }
  private update(id: string, change: (order: Order) => Order): Order {
    const order = this.getOrder(id);
    if (!order) throw new Error("Pedido não encontrado no cenário.");
    const next = change(order);
    this.orders = this.orders.map((item) => (item.id === id ? next : item));
    return next;
  }
}
