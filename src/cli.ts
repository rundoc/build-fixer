#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { BuildFixer } from './BuildFixer.js';
import { loadEnvFiles, validateRequiredVars } from './utils/env.js';
import { logger } from './utils/logger.js';
import type { BuildFailure } from './types.js';
import fs from 'fs-extra';
import path from 'path';
import os from 'os';

const program = new Command();

program
  .name('build-fixer')
  .description('Multi-agent build fixer with TypeScript')
  .version('1.0.0');

// Fix command
program
  .command('fix')
  .description('Start a build fix process')
  .option('-e, --env-file <paths...>', 'Environment files (can specify multiple)', [])
  .option('-r, --repo <url>', 'Repository URL to fix')
  .option('-b, --branch <branch>', 'Branch to work on', 'main')
  .option('-l, --build-logs <path>', 'Path to build failure logs')
  .option('-u, --build-url <url>', 'URL to CI build failure')
  .option('-m, --monitor', 'Monitor progress after starting', true)
  .option('-v, --verbose', 'Verbose output', false)
  .action(async (options) => {
    console.log(chalk.cyan.bold('🔧 Multi-Agent Build Fixer'));
    console.log('='.repeat(50));

    try {
      // Load environment files
      const envVars = await loadEnvFiles(options.envFile, options.verbose);
      
      // Validate required variables
      const validation = validateRequiredVars(envVars);
      if (!validation.valid) {
        console.error(chalk.red(`❌ Missing required variables: ${validation.missing.join(', ')}`));
        process.exit(1);
      }
      
      console.log(chalk.green('✅ All required environment variables present'));

      // Load build logs if provided
      let logsContent = '';
      if (options.buildLogs) {
        logsContent = await fs.readFile(options.buildLogs, 'utf-8');
        console.log(chalk.blue(`📄 Loaded build logs from ${options.buildLogs}`));
      }

      // Create build failure object
      const buildFailure: BuildFailure = {
        repoUrl: options.repo,
        branch: options.branch,
        logs: logsContent,
        buildUrl: options.buildUrl || '',
        timestamp: new Date().toISOString()
      };

      console.log(chalk.blue(`\n🎯 Target Repository: ${options.repo}`));
      console.log(chalk.blue(`🌿 Branch: ${options.branch}`));

      // Initialize build fixer
      const fixer = new BuildFixer(envVars, options.verbose);
      
      // Start the fix process
      const spinner = ora('Starting build fix process...').start();
      const runId = await fixer.startFix(buildFailure);
      spinner.succeed(chalk.green(`Build fix started with ID: ${runId}`));

      // Monitor if requested
      if (options.monitor) {
        await fixer.monitorProgress(runId);
      } else {
        console.log(chalk.yellow(`\n📝 To monitor progress:`));
        console.log(`   docker logs -f workspace_${runId}`);
        console.log(chalk.yellow(`\n🛑 To stop:`));
        console.log(`   npm run fix stop -- --run-id ${runId}`);
      }
    } catch (error) {
      console.error(chalk.red('❌ Error:'), error);
      process.exit(1);
    }
  });

// Validate command
program
  .command('validate')
  .description('Validate environment files')
  .option('-e, --env-file <paths...>', 'Environment files to validate', [])
  .action(async (options) => {
    try {
      const envVars = await loadEnvFiles(options.envFile, true);
      const validation = validateRequiredVars(envVars);
      
      if (validation.valid) {
        console.log(chalk.green('✅ All required variables present'));
      } else {
        console.log(chalk.red(`❌ Missing required variables: ${validation.missing.join(', ')}`));
      }

      // Check optional variables
      const optional = ['OPENAI_API_KEY', 'SLACK_TOKEN', 'GITHUB_ORG', 'MAX_AGENTS'];
      const presentOptional = optional.filter(v => envVars[v]);
      const missingOptional = optional.filter(v => !envVars[v]);

      if (presentOptional.length > 0) {
        console.log(chalk.blue(`\n📌 Optional variables present: ${presentOptional.join(', ')}`));
      }
      if (missingOptional.length > 0) {
        console.log(chalk.gray(`📌 Optional variables not set: ${missingOptional.join(', ')}`));
      }

      console.log(chalk.cyan(`\n📊 Total variables loaded: ${Object.keys(envVars).length}`));
    } catch (error) {
      console.error(chalk.red('❌ Error:'), error);
      process.exit(1);
    }
  });

// Init command
program
  .command('init')
  .description('Create template environment files')
  .option('-t, --template <type>', 'Template type', 'api-keys')
  .option('-o, --output <path>', 'Output file path')
  .action(async (options) => {
    const templates = {
      'api-keys': {
        defaultPath: '~/.build-fixer/api-keys.env.template',
        content: `# Global API Keys - Store in ~/.build-fixer/api-keys.env
# These are reused across all projects

ANTHROPIC_API_KEY=sk-ant-your_anthropic_key_here
OPENAI_API_KEY=sk-your_openai_key_here
SLACK_TOKEN=xoxb-your_slack_token_here
`
      },
      'project': {
        defaultPath: './project-settings.env.template',
        content: `# Project-specific settings
# Commit this file to the repository

GITHUB_TOKEN=ghp_project_specific_token_here
GITHUB_ORG=your-github-org
MAX_AGENTS=3
AUTO_COMMIT=true
RUN_TESTS=true
TEST_COMMAND=npm test
BUILD_COMMAND=npm run build
`
      },
      'local': {
        defaultPath: './.env.local.template',
        content: `# Local developer overrides
# Add .env.local to .gitignore

# Override any project settings here
GITHUB_TOKEN=ghp_your_personal_token
MAX_AGENTS=1
VERBOSE_LOGGING=true
DEBUG_MODE=true
`
      }
    };

    const template = templates[options.template as keyof typeof templates];
    if (!template) {
      console.error(chalk.red(`Unknown template: ${options.template}`));
      process.exit(1);
    }

    const outputPath = options.output || template.defaultPath.replace('~', os.homedir());
    const outputDir = path.dirname(outputPath);
    
    await fs.ensureDir(outputDir);
    await fs.writeFile(outputPath, template.content);
    
    console.log(chalk.green(`✅ Created template: ${outputPath}`));
    console.log(chalk.yellow('\nNext steps:'));
    console.log(`1. Copy template: cp ${outputPath} ${outputPath.replace('.template', '')}`);
    console.log(`2. Edit with your values: vim ${outputPath.replace('.template', '')}`);
    console.log(`3. Use in build-fixer: npm run fix -- -e ${outputPath.replace('.template', '')} -r <repo_url>`);
  });

// List command
program
  .command('list')
  .description('List all running build fix processes')
  .action(async () => {
    const fixer = new BuildFixer({});
    await fixer.listRunning();
  });

// Stop command
program
  .command('stop')
  .description('Stop a running build fix process')
  .option('-r, --run-id <id>', 'Run ID to stop')
  .action(async (options) => {
    const fixer = new BuildFixer({});
    await fixer.stop(options.runId);
  });

program.parse();