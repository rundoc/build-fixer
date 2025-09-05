import { Anthropic } from '@anthropic-ai/sdk';
import { glob } from 'glob';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs-extra';
import type { AgentTask, BuildFailure } from './types.js';
import { SubAgent } from './subAgent.js';
import { logger } from './utils/logger.js';

const execAsync = promisify(exec);

export class WorkspaceCoordinator {
  private workspacePath: string;
  private oversightUrl: string;
  private anthropic: Anthropic;
  private tasks: AgentTask[] = [];
  private agents: Map<string, SubAgent> = new Map();
  private fileLocks: Map<string, string> = new Map();

  constructor(workspacePath: string, oversightUrl: string) {
    this.workspacePath = workspacePath;
    this.oversightUrl = oversightUrl;
    this.anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY!
    });
  }

  async initializeWorkspace(repoUrl: string, branch: string): Promise<void> {
    const repoPath = path.join(this.workspacePath, 'repo');
    
    if (await fs.pathExists(repoPath)) {
      // Update existing repo
      await execAsync('git fetch --all', { cwd: repoPath });
      await execAsync(`git checkout ${branch}`, { cwd: repoPath });
      await execAsync('git pull', { cwd: repoPath });
    } else {
      // Clone new repo
      await execAsync(`git clone -b ${branch} ${repoUrl} ${repoPath}`);
    }
    
    logger.info(`Workspace initialized with ${repoUrl} on branch ${branch}`);
  }

  async analyzeBuildFailure(buildLogs: string): Promise<AgentTask[]> {
    const workspaceStructure = await this.getWorkspaceStructure();
    
    const response = await this.anthropic.messages.create({
      model: 'claude-3-opus-20240229',
      max_tokens: 2000,
      messages: [{
        role: 'user',
        content: `Analyze this build failure and create parallel tasks that different agents can work on simultaneously:
        
        ${buildLogs}
        
        Workspace contents:
        ${workspaceStructure}
        
        Create tasks that can be done in parallel without conflict. Return JSON:
        {
          "tasks": [
            {
              "id": "task_1",
              "description": "Fix TypeScript compilation errors in components",
              "fileScope": ["src/components/*.tsx", "src/types/*.ts"],
              "estimatedComplexity": "medium"
            }
          ]
        }
        
        Important: Make sure fileScope patterns don't overlap between tasks.`
      }]
    });

    const content = response.content[0];
    if (content.type !== 'text') {
      throw new Error('Unexpected response type from Claude');
    }
    const result = JSON.parse(content.text);
    
    return result.tasks.map((task: any) => ({
      id: task.id,
      description: task.description,
      fileScope: task.fileScope,
      status: 'pending' as const
    }));
  }

  private async getWorkspaceStructure(): Promise<string> {
    const repoPath = path.join(this.workspacePath, 'repo');
    const files = await glob('**/*', {
      cwd: repoPath,
      ignore: ['node_modules/**', '.git/**', 'dist/**', 'build/**'],
      nodir: true,
      maxDepth: 5
    });
    
    return files.slice(0, 100).join('\n');
  }

  async spawnAgent(agentId: string, task: AgentTask): Promise<void> {
    const agent = new SubAgent({
      agentId,
      task,
      workspacePath: path.join(this.workspacePath, 'repo'),
      oversightUrl: this.oversightUrl
    });
    
    this.agents.set(agentId, agent);
    task.assignedAgent = agentId;
    task.status = 'in_progress';
    
    // Run agent asynchronously
    agent.execute().catch(error => {
      logger.error(`Agent ${agentId} failed:`, error);
      task.status = 'failed';
    });
    
    logger.info(`Spawned agent ${agentId} for task ${task.id}`);
  }

  acquireFileLock(agentId: string, filepath: string): boolean {
    if (this.fileLocks.has(filepath)) {
      return this.fileLocks.get(filepath) === agentId;
    }
    
    this.fileLocks.set(filepath, agentId);
    return true;
  }

  releaseFileLock(agentId: string, filepath: string): void {
    if (this.fileLocks.get(filepath) === agentId) {
      this.fileLocks.delete(filepath);
    }
  }

  releaseAllLocks(agentId: string): void {
    for (const [filepath, owner] of this.fileLocks.entries()) {
      if (owner === agentId) {
        this.fileLocks.delete(filepath);
      }
    }
  }

  async coordinateBuildFix(buildFailure: BuildFailure): Promise<void> {
    // Initialize workspace
    await this.initializeWorkspace(buildFailure.repoUrl, buildFailure.branch);
    
    // Analyze and create tasks
    this.tasks = await this.analyzeBuildFailure(buildFailure.logs);
    
    // Spawn agents for each task
    for (let i = 0; i < this.tasks.length; i++) {
      const task = this.tasks[i];
      const agentId = `agent_${i + 1}`;
      await this.spawnAgent(agentId, task);
      await new Promise(resolve => setTimeout(resolve, 1000)); // Stagger starts
    }
    
    // Monitor progress
    while (this.tasks.some(t => t.status === 'in_progress' || t.status === 'pending')) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      this.logProgress();
    }
    
    // Commit and push changes
    await this.finalizeChanges();
  }

  private logProgress(): void {
    for (const task of this.tasks) {
      logger.info(`Task ${task.id}: ${task.status} - ${task.description}`);
    }
  }

  private async finalizeChanges(): Promise<void> {
    const repoPath = path.join(this.workspacePath, 'repo');
    
    try {
      await execAsync('git add -A', { cwd: repoPath });
      
      const commitMessage = `Fix build issues\n\n${
        this.tasks.map(t => `- ${t.description}`).join('\n')
      }`;
      
      await execAsync(`git commit -m "${commitMessage}"`, { cwd: repoPath });
      await execAsync('git push', { cwd: repoPath });
      
      logger.info('Changes committed and pushed successfully');
    } catch (error) {
      logger.error('Failed to finalize changes:', error);
    }
  }
}