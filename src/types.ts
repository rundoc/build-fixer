export interface BuildFailure {
  repoUrl: string;
  branch: string;
  logs: string;
  buildUrl?: string;
  timestamp: string;
}

export interface EnvVars {
  [key: string]: string;
}

export interface AgentTask {
  id: string;
  description: string;
  fileScope: string[];
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  assignedAgent?: string;
}

export interface SubAgentConfig {
  agentId: string;
  task: AgentTask;
  workspacePath: string;
  oversightUrl: string;
}

export interface ActionRequest {
  agentId: string;
  action: string;
  details: any;
  justification: string;
  taskContext: string;
}

export interface ActionResponse {
  approved: boolean;
  reason: string;
  alternative?: string;
}