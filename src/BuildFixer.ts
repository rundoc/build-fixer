import Docker from 'dockerode';
import chalk from 'chalk';
import yaml from 'js-yaml';
import fs from 'fs-extra';
import { logger } from './utils/logger.js';
import type { BuildFailure, EnvVars } from './types.js';

export class BuildFixer {
  private docker: Docker;
  private envVars: EnvVars;
  private verbose: boolean;

  constructor(envVars: EnvVars, verbose = false) {
    this.docker = new Docker();
    this.envVars = envVars;
    this.verbose = verbose;
  }

  async startFix(buildFailure: BuildFailure): Promise<string> {
    const runId = `build_fix_${new Date().toISOString().replace(/[:.]/g, '-')}`;
    
    // Create docker-compose override
    const composeOverride = {
      version: '3.8',
      services: {
        oversight: {
          environment: Object.keys(this.envVars),
          container_name: `oversight_${runId}`
        },
        'agent-workspace': {
          environment: [
            ...Object.keys(this.envVars),
            `BUILD_FAILURE=${JSON.stringify(buildFailure)}`,
            `RUN_ID=${runId}`
          ],
          container_name: `workspace_${runId}`
        }
      }
    };

    // Write override file
    const overridePath = `.compose-override-${runId}.yml`;
    await fs.writeFile(overridePath, yaml.dump(composeOverride));

    try {
      // Start containers using docker-compose
      const { exec } = await import('child_process');
      const { promisify } = await import('util');
      const execAsync = promisify(exec);
      
      const env = { ...process.env, ...this.envVars };
      
      await execAsync(
        `docker-compose -f docker-compose.yml -f ${overridePath} --project-name ${runId} up -d`,
        { env }
      );
      
      return runId;
    } finally {
      // Clean up override file
      await fs.remove(overridePath);
    }
  }

  async monitorProgress(runId: string): Promise<void> {
    const containerName = `workspace_${runId}`;
    
    console.log(chalk.blue(`\n📊 Monitoring progress for ${containerName}...`));
    console.log(chalk.gray('Press Ctrl+C to stop monitoring (containers will continue running)\n'));

    try {
      const container = this.docker.getContainer(containerName);
      const stream = await container.logs({
        stdout: true,
        stderr: true,
        follow: true,
        tail: 50
      });

      stream.on('data', (chunk: Buffer) => {
        const line = chunk.toString('utf8').trim();
        
        // Color code based on content
        if (line.includes('ERROR')) {
          console.log(chalk.red(line));
        } else if (line.includes('WARNING')) {
          console.log(chalk.yellow(line));
        } else if (line.includes('SUCCESS') || line.includes('✅')) {
          console.log(chalk.green(line));
        } else if (line.includes('INFO')) {
          console.log(chalk.blue(line));
        } else {
          console.log(line);
        }
      });

      // Wait for Ctrl+C
      await new Promise((resolve) => {
        process.on('SIGINT', resolve);
      });

    } catch (error) {
      console.error(chalk.red('❌ Error monitoring container:'), error);
    }
  }

  async listRunning(): Promise<void> {
    const containers = await this.docker.listContainers({
      filters: { label: ['build-fixer=true'] }
    });

    if (containers.length === 0) {
      console.log(chalk.gray('No running build fix processes found'));
      return;
    }

    console.log(chalk.cyan.bold('Running Build Fix Processes:'));
    console.log('-'.repeat(60));

    for (const container of containers) {
      if (container.Names[0].includes('workspace_')) {
        const runId = container.Names[0].replace('/workspace_', '');
        const status = container.State;
        const created = new Date(container.Created * 1000).toLocaleString();
        
        const statusColored = status === 'running' 
          ? chalk.green(status) 
          : chalk.yellow(status);
        
        console.log(`Run ID: ${runId} | Status: ${statusColored} | Started: ${created}`);
      }
    }
  }

  async stop(runId: string): Promise<void> {
    const { exec } = await import('child_process');
    const { promisify } = await import('util');
    const execAsync = promisify(exec);
    
    await execAsync(`docker-compose --project-name ${runId} down -v`);
    console.log(chalk.green(`✅ Stopped containers for run ${runId}`));
  }
}