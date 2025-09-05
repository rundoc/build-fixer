import { Anthropic } from '@anthropic-ai/sdk';
import fs from 'fs-extra';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import type { SubAgentConfig, ActionRequest, ActionResponse } from './types.js';
import { logger } from './utils/logger.js';
import axios from 'axios';

const execAsync = promisify(exec);

export class SubAgent {
  private config: SubAgentConfig;
  private anthropic: Anthropic;

  constructor(config: SubAgentConfig) {
    this.config = config;
    this.anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY!
    });
  }

  async execute(): Promise<void> {
    logger.info(`Agent ${this.config.agentId} starting task: ${this.config.task.description}`);
    
    try {
      // Analyze the task and files
      const analysis = await this.analyzeTask();
      
      // Generate solution
      const solution = await this.generateSolution(analysis);
      
      // Apply fixes
      await this.applyFixes(solution);
      
      // Verify the fix
      const verified = await this.verifyFix();
      
      if (verified) {
        this.config.task.status = 'completed';
        logger.info(`Agent ${this.config.agentId} completed task successfully`);
      } else {
        this.config.task.status = 'failed';
        logger.error(`Agent ${this.config.agentId} failed to verify fix`);
      }
    } catch (error) {
      this.config.task.status = 'failed';
      logger.error(`Agent ${this.config.agentId} encountered error:`, error);
    }
  }

  private async analyzeTask(): Promise<string> {
    // Read relevant files based on fileScope
    const fileContents: Record<string, string> = {};
    
    for (const pattern of this.config.task.fileScope) {
      const files = await this.findFiles(pattern);
      
      for (const file of files) {
        const content = await fs.readFile(
          path.join(this.config.workspacePath, file), 
          'utf-8'
        );
        fileContents[file] = content;
      }
    }
    
    // Use Claude to analyze the problem
    const response = await this.anthropic.messages.create({
      model: 'claude-3-opus-20240229',
      max_tokens: 2000,
      messages: [{
        role: 'user',
        content: `Analyze this build fix task:
        
        Task: ${this.config.task.description}
        
        Relevant files:
        ${JSON.stringify(fileContents, null, 2)}
        
        Provide a detailed analysis of what needs to be fixed.`
      }]
    });
    
    const content = response.content[0];
    if (content.type !== 'text') {
      throw new Error('Unexpected response type from Claude');
    }
    return content.text;
  }

  private async generateSolution(analysis: string): Promise<any> {
    const response = await this.anthropic.messages.create({
      model: 'claude-3-opus-20240229',
      max_tokens: 3000,
      messages: [{
        role: 'user',
        content: `Based on this analysis, generate the fix:
        
        ${analysis}
        
        Return a JSON object with the following structure:
        {
          "files": [
            {
              "path": "file/path.ts",
              "changes": [
                {
                  "type": "replace",
                  "search": "old code",
                  "replace": "new code"
                }
              ]
            }
          ],
          "commands": ["npm install something", "npm run build"]
        }`
      }]
    });
    
    const content = response.content[0];
    if (content.type !== 'text') {
      throw new Error('Unexpected response type from Claude');
    }
    return JSON.parse(content.text);
  }

  private async applyFixes(solution: any): Promise<void> {
    // Request approval for each file change
    for (const file of solution.files) {
      const approved = await this.requestApproval({
        agentId: this.config.agentId,
        action: 'modify_file',
        details: {
          file: file.path,
          changes: file.changes
        },
        justification: `Fixing ${this.config.task.description}`,
        taskContext: this.config.task.description
      });
      
      if (approved) {
        await this.applyFileChanges(file);
      }
    }
    
    // Execute commands
    for (const command of solution.commands || []) {
      const approved = await this.requestApproval({
        agentId: this.config.agentId,
        action: 'execute_command',
        details: { command },
        justification: `Required for ${this.config.task.description}`,
        taskContext: this.config.task.description
      });
      
      if (approved) {
        await execAsync(command, { cwd: this.config.workspacePath });
      }
    }
  }

  private async applyFileChanges(file: any): Promise<void> {
    const filePath = path.join(this.config.workspacePath, file.path);
    let content = await fs.readFile(filePath, 'utf-8');
    
    for (const change of file.changes) {
      if (change.type === 'replace') {
        content = content.replace(change.search, change.replace);
      } else if (change.type === 'append') {
        content += '\n' + change.content;
      } else if (change.type === 'prepend') {
        content = change.content + '\n' + content;
      }
    }
    
    await fs.writeFile(filePath, content);
    logger.info(`Agent ${this.config.agentId} modified ${file.path}`);
  }

  private async requestApproval(request: ActionRequest): Promise<boolean> {
    try {
      const response = await axios.post<ActionResponse>(
        `${this.config.oversightUrl}/approve`,
        request
      );
      
      return response.data.approved;
    } catch (error) {
      logger.error(`Failed to get approval for action:`, error);
      return false;
    }
  }

  private async verifyFix(): Promise<boolean> {
    // Run build/test commands to verify the fix
    try {
      const buildCommand = process.env.BUILD_COMMAND || 'npm run build';
      await execAsync(buildCommand, { cwd: this.config.workspacePath });
      
      if (process.env.RUN_TESTS === 'true') {
        const testCommand = process.env.TEST_COMMAND || 'npm test';
        await execAsync(testCommand, { cwd: this.config.workspacePath });
      }
      
      return true;
    } catch (error) {
      logger.error(`Verification failed:`, error);
      return false;
    }
  }

  private async findFiles(pattern: string): Promise<string[]> {
    const { glob } = await import('glob');
    return await glob(pattern, {
      cwd: this.config.workspacePath,
      ignore: ['node_modules/**', '.git/**']
    });
  }
}