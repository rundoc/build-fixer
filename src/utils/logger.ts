import winston from 'winston';
import chalk from 'chalk';

const colorizeLevel = (level: string) => {
  const colors = {
    error: chalk.red,
    warn: chalk.yellow,
    info: chalk.blue,
    debug: chalk.gray,
    verbose: chalk.cyan
  };
  return colors[level as keyof typeof colors]?.(level.toUpperCase()) || level;
};

const consoleFormat = winston.format.printf(({ level, message, timestamp, ...metadata }) => {
  const ts = timestamp ? new Date(timestamp as string).toLocaleTimeString() : new Date().toLocaleTimeString();
  const meta = Object.keys(metadata).length ? JSON.stringify(metadata, null, 2) : '';
  return `${chalk.gray(ts)} ${colorizeLevel(level)} ${message} ${meta}`;
});

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.splat()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        consoleFormat
      )
    }),
    new winston.transports.File({
      filename: 'build-fixer.log',
      format: winston.format.json()
    })
  ]
});

// Export convenience methods
export const logInfo = (message: string, ...args: any[]) => logger.info(message, ...args);
export const logError = (message: string, ...args: any[]) => logger.error(message, ...args);
export const logWarn = (message: string, ...args: any[]) => logger.warn(message, ...args);
export const logDebug = (message: string, ...args: any[]) => logger.debug(message, ...args);