import fs from 'fs-extra';
import path from 'path';
import os from 'os';
import chalk from 'chalk';

export async function loadEnvFiles(
  filePaths: string[], 
  verbose = false
): Promise<Record<string, string>> {
  const envVars: Record<string, string> = {};
  
  for (const filePath of filePaths) {
    const resolvedPath = filePath.startsWith('~') 
      ? path.join(os.homedir(), filePath.slice(2))
      : filePath;
    
    if (!await fs.pathExists(resolvedPath)) {
      throw new Error(`Environment file not found: ${resolvedPath}`);
    }
    
    const fileVars = await loadEnvFile(resolvedPath, envVars);
    Object.assign(envVars, fileVars);
    
    if (verbose) {
      console.log(chalk.blue(`📁 Loaded ${Object.keys(fileVars).length} vars from ${resolvedPath}`));
      if (Object.keys(fileVars).length <= 10) {
        console.log(`   Keys: ${Object.keys(fileVars).join(', ')}`);
      }
    }
  }
  
  return envVars;
}

async function loadEnvFile(
  filePath: string, 
  existingVars: Record<string, string>
): Promise<Record<string, string>> {
  const content = await fs.readFile(filePath, 'utf-8');
  const vars: Record<string, string> = {};
  
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    
    // Skip comments and empty lines
    if (!trimmed || trimmed.startsWith('#')) continue;
    
    const [key, ...valueParts] = trimmed.split('=');
    if (!key || valueParts.length === 0) continue;
    
    let value = valueParts.join('=').trim();
    
    // Remove quotes
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    
    // Expand variables
    value = expandVariables(value, { ...existingVars, ...vars });
    
    vars[key.trim()] = value;
  }
  
  return vars;
}

function expandVariables(
  value: string, 
  vars: Record<string, string>
): string {
  // Replace ${VAR} and $VAR patterns
  return value.replace(/\$\{([^}]+)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, p1, p2) => {
    const varName = p1 || p2;
    return vars[varName] || match;
  });
}

export function validateRequiredVars(envVars: Record<string, string>): {
  valid: boolean;
  missing: string[];
} {
  const required = ['GITHUB_TOKEN', 'ANTHROPIC_API_KEY'];
  const missing = required.filter(v => !envVars[v]);
  
  return {
    valid: missing.length === 0,
    missing
  };
}