import { createInterface } from 'readline';
import { stdin, stdout, stderr } from 'process';
import * as fs from 'fs/promises';
import * as path from 'path';
import fg from 'fast-glob';

interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number;
  method: string;
  params?: any;
}

interface JsonRpcResponse {
  jsonrpc: string;
  id?: string | number;
  result?: any;
  error?: any;
}

class FileSearchMcpServer {
  async start() {
    stderr.write('File Search MCP Server 启动中...\n');

    const rl = createInterface({
      input: stdin,
      output: stdout,
      terminal: false
    });

    rl.on('line', async (line) => {
      try {
        const request: JsonRpcRequest = JSON.parse(line);
        const response = await this.handleRequest(request);
        stdout.write(JSON.stringify(response) + '\n');
      } catch (error) {
        stderr.write(`错误: ${error}\n`);
      }
    });
  }

  private async handleRequest(request: JsonRpcRequest): Promise<JsonRpcResponse> {
    const { method, params, id } = request;

    try {
      let result: any;

      switch (method) {
        case 'initialize':
          result = this.handleInitialize();
          break;
        case 'tools/list':
          result = this.handleListTools();
          break;
        case 'tools/call':
          result = await this.handleToolCall(params);
          break;
        default:
          throw new Error(`Unknown method: ${method}`);
      }

      return {
        jsonrpc: '2.0',
        id,
        result
      };
    } catch (error: any) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: error.message
        }
      };
    }
  }

  private handleInitialize() {
    return {
      protocolVersion: '2024-11-05',
      serverInfo: {
        name: 'file-search-mcp',
        version: '1.0.0'
      },
      capabilities: {
        tools: {}
      }
    };
  }

  private handleListTools() {
    return {
      tools: [
        {
          name: 'search_files',
          description: '按文件名搜索文件（支持通配符）',
          inputSchema: {
            type: 'object',
            properties: {
              pattern: {
                type: 'string',
                description: '搜索模式（支持 *, ?, **）'
              },
              directory: {
                type: 'string',
                description: '搜索目录（默认为当前目录）'
              },
              max_results: {
                type: 'number',
                description: '最大结果数（默认50）'
              }
            },
            required: ['pattern']
          }
        },
        {
          name: 'search_content',
          description: '在文件内容中搜索关键词',
          inputSchema: {
            type: 'object',
            properties: {
              keyword: {
                type: 'string',
                description: '搜索关键词'
              },
              directory: {
                type: 'string',
                description: '搜索目录'
              },
              file_pattern: {
                type: 'string',
                description: '文件类型过滤（如 *.txt）'
              }
            },
            required: ['keyword']
          }
        },
        {
          name: 'get_file_info',
          description: '获取文件详细信息',
          inputSchema: {
            type: 'object',
            properties: {
              filepath: {
                type: 'string',
                description: '文件路径'
              }
            },
            required: ['filepath']
          }
        },
        {
          name: 'find_recent_files',
          description: '查找最近修改的文件',
          inputSchema: {
            type: 'object',
            properties: {
              directory: {
                type: 'string',
                description: '搜索目录'
              },
              days: {
                type: 'number',
                description: '最近N天内修改的文件（默认7天）'
              },
              limit: {
                type: 'number',
                description: '最大结果数（默认20）'
              }
            }
          }
        }
      ]
    };
  }

  private async handleToolCall(params: any) {
    const { name, arguments: args } = params;

    let result: string;

    switch (name) {
      case 'search_files':
        result = await this.searchFiles(args);
        break;
      case 'search_content':
        result = await this.searchContent(args);
        break;
      case 'get_file_info':
        result = await this.getFileInfo(args);
        break;
      case 'find_recent_files':
        result = await this.findRecentFiles(args);
        break;
      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return {
      content: [
        {
          type: 'text',
          text: result
        }
      ]
    };
  }

  private async searchFiles(args: any): Promise<string> {
    const { pattern, directory = '.', max_results = 50 } = args;

    const files = await fg(pattern, {
      cwd: directory,
      absolute: false,
      ignore: ['node_modules/**', '.git/**']
    });

    const results = files.slice(0, max_results);
    
    let output = `=== 文件搜索结果 ===\n`;
    output += `模式: ${pattern}\n`;
    output += `目录: ${directory}\n`;
    output += `找到 ${files.length} 个文件${files.length > max_results ? `（显示前${max_results}个）` : ''}\n\n`;

    if (results.length === 0) {
      output += '未找到匹配的文件。\n';
    } else {
      results.forEach((file, index) => {
        output += `${index + 1}. ${file}\n`;
      });
    }

    return output;
  }

  private async searchContent(args: any): Promise<string> {
    const { keyword, directory = '.', file_pattern = '**/*' } = args;

    const files = await fg(file_pattern, {
      cwd: directory,
      absolute: true,
      ignore: ['node_modules/**', '.git/**', '**/dist/**', '**/build/**']
    });

    let output = `=== 内容搜索结果 ===\n`;
    output += `关键词: ${keyword}\n`;
    output += `目录: ${directory}\n\n`;

    let matchCount = 0;

    for (const file of files.slice(0, 100)) { // 限制搜索文件数
      try {
        const content = await fs.readFile(file, 'utf-8');
        const lines = content.split('\n');
        
        const matches: string[] = [];
        lines.forEach((line, lineNum) => {
          if (line.includes(keyword)) {
            matches.push(`  行 ${lineNum + 1}: ${line.trim()}`);
          }
        });

        if (matches.length > 0) {
          matchCount++;
          output += `\n📄 ${file}\n`;
          output += matches.slice(0, 5).join('\n'); // 每个文件最多显示5行
          if (matches.length > 5) {
            output += `\n  ... 还有 ${matches.length - 5} 行匹配\n`;
          }
          output += '\n';
        }
      } catch (error) {
        // 跳过无法读取的文件（如二进制文件）
      }
    }

    if (matchCount === 0) {
      output += '未找到包含该关键词的文件。\n';
    } else {
      output += `\n找到 ${matchCount} 个文件包含该关键词。\n`;
    }

    return output;
  }

  private async getFileInfo(args: any): Promise<string> {
    const { filepath } = args;

    try {
      const stats = await fs.stat(filepath);
      
      let output = `=== 文件信息 ===\n`;
      output += `路径: ${filepath}\n`;
      output += `类型: ${stats.isDirectory() ? '目录' : '文件'}\n`;
      output += `大小: ${this.formatBytes(stats.size)}\n`;
      output += `创建时间: ${stats.birthtime.toLocaleString('zh-CN')}\n`;
      output += `修改时间: ${stats.mtime.toLocaleString('zh-CN')}\n`;
      output += `访问时间: ${stats.atime.toLocaleString('zh-CN')}\n`;

      if (!stats.isDirectory()) {
        const ext = path.extname(filepath);
        output += `扩展名: ${ext || '(无)'}\n`;
      }

      return output;
    } catch (error: any) {
      return `错误: 无法获取文件信息 - ${error.message}`;
    }
  }

  private async findRecentFiles(args: any): Promise<string> {
    const { directory = '.', days = 7, limit = 20 } = args;

    const files = await fg('**/*', {
      cwd: directory,
      absolute: true,
      ignore: ['node_modules/**', '.git/**'],
      onlyFiles: true
    });

    const cutoffTime = Date.now() - (days * 24 * 60 * 60 * 1000);
    const recentFiles: Array<{ path: string; mtime: Date; size: number }> = [];

    for (const file of files) {
      try {
        const stats = await fs.stat(file);
        if (stats.mtime.getTime() > cutoffTime) {
          recentFiles.push({
            path: file,
            mtime: stats.mtime,
            size: stats.size
          });
        }
      } catch (error) {
        // 跳过无法访问的文件
      }
    }

    recentFiles.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
    const results = recentFiles.slice(0, limit);

    let output = `=== 最近修改的文件 ===\n`;
    output += `目录: ${directory}\n`;
    output += `时间范围: 最近 ${days} 天\n`;
    output += `找到 ${recentFiles.length} 个文件${recentFiles.length > limit ? `（显示前${limit}个）` : ''}\n\n`;

    if (results.length === 0) {
      output += '未找到最近修改的文件。\n';
    } else {
      results.forEach((file, index) => {
        output += `${index + 1}. ${file.path}\n`;
        output += `   修改时间: ${file.mtime.toLocaleString('zh-CN')}\n`;
        output += `   大小: ${this.formatBytes(file.size)}\n\n`;
      });
    }

    return output;
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  }
}

const server = new FileSearchMcpServer();
server.start();

