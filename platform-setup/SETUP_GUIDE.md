# Platform Build Fixer Setup Guide

This guide will walk you through setting up the build-fixer tool to automatically fix build issues in the Platform repository.

## Prerequisites

1. **Build-fixer installed**: Ensure you have the build-fixer repo cloned and dependencies installed
2. **Docker installed**: Required for running isolated agents
3. **API Keys**: You'll need an Anthropic API key for Claude

## Step 1: Initial Setup

### 1.1 Install Build-Fixer Dependencies

```bash
cd ~/projects/dev/build-fixer
npm install
npm run build
```

### 1.2 Set Up Environment Files

Create your API keys file:

```bash
# Create the directory for global settings
mkdir -p ~/.build-fixer

# Copy the template
cp platform-setup/api-keys.env ~/.build-fixer/api-keys.env

# Edit with your actual API keys
vim ~/.build-fixer/api-keys.env
```

**Required changes in `~/.build-fixer/api-keys.env`:**
- Replace `your_anthropic_api_key_here` with your actual Anthropic API key
- Optionally add OpenAI API key for additional analysis
- Optionally add Slack token for notifications

### 1.3 Configure Platform-Specific Settings

The `platform-settings.env` file is already configured for the platform repo, but you need to add your GitHub token:

```bash
# Edit the platform settings
vim platform-setup/platform-settings.env
```

**Required changes:**
- Replace `your_github_personal_access_token` with a GitHub PAT that has repo access
- Optionally adjust `AUTO_COMMIT` to `true` if you want automatic commits
- Optionally add Convex keys if needed for testing

## Step 2: Usage

### Option A: Quick Fix (Recommended)

The easiest way to fix build issues:

```bash
# From the platform repo directory
cd ~/projects/dev/platform

# Copy the helper script (one time only)
cp ../build-fixer/platform-setup/run-fixer.sh ./fix-build.sh
chmod +x fix-build.sh

# Run the fixer
./fix-build.sh
```

This will:
1. Attempt to build the platform repo
2. If build fails, capture the logs
3. Automatically start the build fixer with the captured logs

### Option B: Manual with Specific Logs

If you have specific build logs to analyze:

```bash
# From the build-fixer directory
cd ~/projects/dev/build-fixer/platform-setup

# Run with specific log file
./fix-platform-build.sh -l /path/to/build-failure.log
```

### Option C: Direct NPM Command

For full control over all options:

```bash
cd ~/projects/dev/build-fixer

npm run fix -- \
  -e ~/.build-fixer/api-keys.env \
  -e platform-setup/platform-settings.env \
  -r https://github.com/rundoc/platform \
  -b main \
  -l /path/to/build.log \
  -v
```

## Step 3: Docker Setup (One-time)

Build the Docker images for the agents:

```bash
cd ~/projects/dev/build-fixer
npm run docker:build
```

## Command Options

### fix-platform-build.sh Options

- `-b, --branch BRANCH`: Specify branch to fix (default: main)
- `-l, --logs FILE`: Path to build failure logs
- `--no-monitor`: Don't monitor progress after starting
- `-v, --verbose`: Enable verbose output
- `-h, --help`: Show help message

## How It Works

1. **Analysis Phase**: The coordinator analyzes build logs and creates parallel tasks
2. **Task Distribution**: Multiple agents are spawned to work on different files
3. **Oversight**: All changes go through an approval system
4. **Testing**: Each fix is tested before being finalized
5. **Completion**: Changes can be automatically committed or left for review

## Common Scenarios

### TypeScript Errors

The fixer excels at:
- Fixing type mismatches
- Adding missing type definitions
- Resolving import issues
- Fixing strict mode violations

### Missing Dependencies

The fixer can:
- Identify missing packages from error messages
- Add them to package.json
- Run the appropriate install command (pnpm for platform)

### Linting Issues

The fixer handles:
- ESLint violations
- Formatting issues
- Import ordering

## Monitoring Progress

When the fixer is running, you'll see:
- Real-time logs from agents
- Color-coded status messages
- Progress on each task

To check running processes:

```bash
cd ~/projects/dev/build-fixer
npm run start list
```

To stop a running fix:

```bash
npm run start stop -- --run-id <run_id>
```

## Troubleshooting

### Docker Issues

If Docker containers fail to start:

```bash
# Rebuild images
npm run docker:build

# Check Docker daemon
docker ps

# Clean up old containers
docker system prune
```

### API Key Issues

If you get authentication errors:
- Verify your Anthropic API key is correct
- Check that the env file has proper permissions: `chmod 600 ~/.build-fixer/api-keys.env`

### Build Still Failing

If the fixer can't resolve all issues:
- Check the logs for what was attempted
- Some issues may require manual intervention (e.g., architectural changes)
- Try running with verbose mode (`-v`) for more details

## Best Practices

1. **Review Changes**: Always review the changes made by the fixer before pushing
2. **Test Locally**: Run tests after fixes are applied
3. **Incremental Fixes**: For complex failures, fix one type of issue at a time
4. **Keep Logs**: Save build logs for debugging if fixes don't work

## Security Notes

- API keys are stored locally and never committed
- GitHub tokens should have minimal required permissions
- Docker isolation prevents agents from affecting your system
- All file changes go through an approval layer

## Support

For issues with the build-fixer tool:
- Check logs in `build-fixer.log`
- Review Docker container logs
- Open an issue at https://github.com/rundoc/build-fixer/issues