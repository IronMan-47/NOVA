import type {
  AgentName,
  SpecialistAgent,
  TaskPlanStep,
  TaskStepAction,
} from '../../src/types/orchestrator';

export interface RegisteredAgentInfo {
  name: AgentName;
  supportedActions: TaskStepAction[];
}

export interface AgentResolutionResult {
  ok: boolean;
  agent?: SpecialistAgent;
  reason?: string;
}

/**
 * M3.3 AgentRegistry.
 *
 * Registers approved specialist agents and validates (name, action) resolution
 * strictly without ever substituting one agent for another.
 */
export class AgentRegistry {
  private readonly agents: Map<AgentName, SpecialistAgent> = new Map();

  public register(agent: SpecialistAgent): void {
    if (!agent || !agent.name) {
      throw new Error('Cannot register specialist agent without a valid name.');
    }
    if (this.agents.has(agent.name)) {
      throw new Error(`Duplicate specialist agent registration rejected: "${agent.name}".`);
    }
    if (!Array.isArray(agent.supportedActions) || agent.supportedActions.length === 0) {
      throw new Error(`Specialist agent "${agent.name}" must declare at least one supported action.`);
    }
    this.agents.set(agent.name, agent);
  }

  public has(name: AgentName): boolean {
    return this.agents.has(name);
  }

  public get(name: AgentName): SpecialistAgent | undefined {
    return this.agents.get(name);
  }

  /**
   * Resolves a registered agent for a concrete TaskPlanStep.
   * Never substitutes a different agent if the requested agent or action is unsupported.
   */
  public resolveForStep(step: TaskPlanStep): AgentResolutionResult {
    const agent = this.agents.get(step.agent);
    if (!agent) {
      return {
        ok: false,
        reason: `Specialist agent "${step.agent}" is not registered.`,
      };
    }

    if (!agent.supportedActions.includes(step.action) || !agent.canExecute(step)) {
      return {
        ok: false,
        reason: `Agent "${step.agent}" does not support action "${step.action}".`,
      };
    }

    return { ok: true, agent };
  }

  public getStatus(): RegisteredAgentInfo[] {
    return Array.from(this.agents.values()).map((agent) => ({
      name: agent.name,
      supportedActions: [...agent.supportedActions],
    }));
  }
}
