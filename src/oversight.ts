import express from 'express';
import { Anthropic } from '@anthropic-ai/sdk';
import type { ActionRequest, ActionResponse } from './types.js';
import { logger } from './utils/logger.js';

export class OversightAgent {
  private app: express.Application;
  private anthropic: Anthropic;
  private port: number;
  private actionHistory: ActionRequest[] = [];

  constructor(port = 8080) {
    this.port = port;
    this.app = express();
    this.app.use(express.json());
    
    this.anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY!
    });
    
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Health check endpoint
    this.app.get('/health', (_req, res) => {
      res.json({ status: 'healthy', uptime: process.uptime() });
    });

    // Action approval endpoint
    this.app.post('/approve', async (req, res) => {
      const request: ActionRequest = req.body;
      
      try {
        const response = await this.evaluateAction(request);
        this.actionHistory.push(request);
        res.json(response);
      } catch (error) {
        logger.error('Error evaluating action:', error);
        res.status(500).json({
          approved: false,
          reason: 'Internal error evaluating action'
        });
      }
    });

    // Get action history
    this.app.get('/history', (_req, res) => {
      res.json(this.actionHistory);
    });

    // Get current status
    this.app.get('/status', (_req, res) => {
      res.json({
        totalActions: this.actionHistory.length,
        recentActions: this.actionHistory.slice(-10)
      });
    });
  }

  private async evaluateAction(request: ActionRequest): Promise<ActionResponse> {
    // Use Claude to evaluate if the action is safe and appropriate
    const response = await this.anthropic.messages.create({
      model: 'claude-3-opus-20240229',
      max_tokens: 500,
      messages: [{
        role: 'user',
        content: `As an oversight agent, evaluate if this action should be approved:
        
        Agent ID: ${request.agentId}
        Action: ${request.action}
        Details: ${JSON.stringify(request.details, null, 2)}
        Justification: ${request.justification}
        Task Context: ${request.taskContext}
        
        Consider:
        1. Is this action safe and won't break the build further?
        2. Is it relevant to the task at hand?
        3. Are there any security concerns?
        4. Could this cause data loss or corruption?
        
        Respond with JSON:
        {
          "approved": true/false,
          "reason": "explanation",
          "alternative": "suggestion if not approved"
        }`
      }]
    });

    try {
      const content = response.content[0];
      if (content.type !== 'text') {
        throw new Error('Unexpected response type from Claude');
      }
      const result = JSON.parse(content.text);
      
      // Additional safety checks
      if (request.action === 'execute_command') {
        // Block dangerous commands
        const dangerousCommands = ['rm -rf', 'format', 'del /f', 'drop database'];
        const command = request.details.command?.toLowerCase() || '';
        
        for (const dangerous of dangerousCommands) {
          if (command.includes(dangerous)) {
            return {
              approved: false,
              reason: `Blocked dangerous command: ${dangerous}`,
              alternative: 'Use safer alternatives or be more specific'
            };
          }
        }
      }
      
      // Log the decision
      logger.info(`Oversight decision for ${request.agentId}: ${result.approved ? 'APPROVED' : 'DENIED'} - ${result.reason}`);
      
      return result;
    } catch (error) {
      // If Claude's response can't be parsed, default to deny
      return {
        approved: false,
        reason: 'Failed to parse evaluation response'
      };
    }
  }

  async start(): Promise<void> {
    return new Promise((resolve) => {
      this.app.listen(this.port, () => {
        logger.info(`Oversight agent listening on port ${this.port}`);
        resolve();
      });
    });
  }
}

// Main entry point for the oversight service
if (import.meta.url === `file://${process.argv[1]}`) {
  const oversight = new OversightAgent();
  oversight.start().catch(error => {
    logger.error('Failed to start oversight agent:', error);
    process.exit(1);
  });
}