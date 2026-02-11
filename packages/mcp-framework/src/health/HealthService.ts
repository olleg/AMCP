import type {
  HealthChecker,
  HealthStatus,
  ComponentHealth,
  StorageAdapter,
} from '../types.js';

/**
 * Health service - aggregates health checks from multiple components
 */
export class HealthService {
  private checkers: HealthChecker[] = [];
  private startTime: number = Date.now();
  private version: string;

  constructor(version: string = '1.0.0') {
    this.version = version;
  }

  /**
   * Add a health checker
   */
  addChecker(checker: HealthChecker): this {
    this.checkers.push(checker);
    return this;
  }

  /**
   * Get aggregated health status
   */
  async getHealth(): Promise<HealthStatus> {
    const checks: Record<string, ComponentHealth> = {};
    let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';

    // Run all health checks in parallel
    const results = await Promise.all(
      this.checkers.map(async (checker) => {
        try {
          const result = await checker.check();
          return { name: checker.name, result };
        } catch (error) {
          return {
            name: checker.name,
            result: {
              status: 'unhealthy' as const,
              error: error instanceof Error ? error.message : String(error),
            },
          };
        }
      })
    );

    // Aggregate results
    for (const { name, result } of results) {
      checks[name] = result;

      if (result.status === 'unhealthy') {
        overallStatus = 'unhealthy';
      } else if (result.status !== 'healthy' && overallStatus === 'healthy') {
        overallStatus = 'degraded';
      }
    }

    return {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: Math.floor((Date.now() - this.startTime) / 1000),
      version: this.version,
      checks,
    };
  }

  /**
   * Reset uptime counter
   */
  resetUptime(): void {
    this.startTime = Date.now();
  }
}

/**
 * Storage health checker
 */
export class StorageHealthChecker implements HealthChecker {
  public readonly name = 'storage';
  private storage: StorageAdapter;

  constructor(storage: StorageAdapter) {
    this.storage = storage;
  }

  async check(): Promise<ComponentHealth> {
    const start = performance.now();

    try {
      const healthy = await this.storage.ping();
      const latencyMs = Math.round(performance.now() - start);

      return {
        status: healthy ? 'healthy' : 'unhealthy',
        latencyMs,
      };
    } catch (error) {
      const latencyMs = Math.round(performance.now() - start);

      return {
        status: 'unhealthy',
        latencyMs,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

/**
 * Create a custom health checker from a function
 */
export function createHealthChecker(
  name: string,
  checkFn: () => Promise<boolean>
): HealthChecker {
  return {
    name,
    async check(): Promise<ComponentHealth> {
      const start = performance.now();

      try {
        const healthy = await checkFn();
        const latencyMs = Math.round(performance.now() - start);

        return {
          status: healthy ? 'healthy' : 'unhealthy',
          latencyMs,
        };
      } catch (error) {
        const latencyMs = Math.round(performance.now() - start);

        return {
          status: 'unhealthy',
          latencyMs,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}
