import Docker from 'dockerode';
import { logger } from './logger.js';
import stream from 'stream';

export class DockerUtils {
  private docker: Docker;

  constructor() {
    this.docker = new Docker();
  }

  async containerExists(name: string): Promise<boolean> {
    try {
      const container = this.docker.getContainer(name);
      await container.inspect();
      return true;
    } catch (error) {
      return false;
    }
  }

  async removeContainer(name: string): Promise<void> {
    try {
      const container = this.docker.getContainer(name);
      await container.stop();
      await container.remove();
      logger.info(`Removed container: ${name}`);
    } catch (error) {
      logger.debug(`Container ${name} not found or already removed`);
    }
  }

  async pullImage(imageName: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.docker.pull(imageName, (err: Error | null, stream: NodeJS.ReadableStream) => {
        if (err) {
          reject(err);
          return;
        }

        this.docker.modem.followProgress(stream, (err: Error | null, _output: any[]) => {
          if (err) {
            reject(err);
          } else {
            logger.info(`Successfully pulled image: ${imageName}`);
            resolve();
          }
        });
      });
    });
  }

  async createNetwork(name: string): Promise<void> {
    try {
      const networks = await this.docker.listNetworks();
      const exists = networks.some(n => n.Name === name);
      
      if (!exists) {
        await this.docker.createNetwork({
          Name: name,
          Driver: 'bridge'
        });
        logger.info(`Created network: ${name}`);
      }
    } catch (error) {
      logger.error(`Failed to create network ${name}:`, error);
      throw error;
    }
  }

  async execInContainer(
    containerName: string, 
    command: string[]
  ): Promise<string> {
    const container = this.docker.getContainer(containerName);
    const exec = await container.exec({
      Cmd: command,
      AttachStdout: true,
      AttachStderr: true
    });

    const execStream = await exec.start({});
    
    return new Promise((resolve, reject) => {
      let output = '';
      const outputStream = new stream.PassThrough();
      
      outputStream.on('data', (chunk) => {
        output += chunk.toString();
      });

      container.modem.demuxStream(execStream, outputStream, outputStream);
      
      execStream.on('end', () => {
        resolve(output);
      });
      
      execStream.on('error', reject);
    });
  }

  async getContainerLogs(
    containerName: string, 
    tail = 100
  ): Promise<string> {
    const container = this.docker.getContainer(containerName);
    const logs = await container.logs({
      stdout: true,
      stderr: true,
      tail
    });
    
    return logs.toString('utf8');
  }

  async waitForContainer(
    containerName: string, 
    timeout = 30000
  ): Promise<void> {
    const startTime = Date.now();
    
    while (Date.now() - startTime < timeout) {
      const exists = await this.containerExists(containerName);
      if (exists) {
        const container = this.docker.getContainer(containerName);
        const info = await container.inspect();
        
        if (info.State.Running) {
          logger.info(`Container ${containerName} is running`);
          return;
        }
      }
      
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    throw new Error(`Timeout waiting for container ${containerName}`);
  }

  async listContainersWithLabel(label: string): Promise<Docker.ContainerInfo[]> {
    return await this.docker.listContainers({
      all: true,
      filters: {
        label: [label]
      }
    });
  }

  async cleanupOldContainers(
    labelFilter: string, 
    maxAge: number = 24 * 60 * 60 * 1000 // 24 hours
  ): Promise<void> {
    const containers = await this.listContainersWithLabel(labelFilter);
    const now = Date.now();
    
    for (const containerInfo of containers) {
      const created = containerInfo.Created * 1000;
      
      if (now - created > maxAge) {
        const container = this.docker.getContainer(containerInfo.Id);
        
        try {
          if (containerInfo.State === 'running') {
            await container.stop();
          }
          await container.remove();
          logger.info(`Cleaned up old container: ${containerInfo.Names[0]}`);
        } catch (error) {
          logger.error(`Failed to cleanup container ${containerInfo.Names[0]}:`, error);
        }
      }
    }
  }
}

export const dockerUtils = new DockerUtils();