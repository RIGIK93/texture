// Texture's call_buffer tool: lets Pi list open buffers and invoke structured methods they expose via plugins.callBuffer().
const question = 'texture:call_buffer';

export default function (pi) {
  pi.registerTool({
    name: 'call_buffer',
    label: 'Call Buffer',
    description: 'Lists Texture UI buffers and invokes structured methods exposed by open buffers (built-in views and plugins). ' +
      'Use action "list" to discover buffers and their methods (openOnly defaults to true). ' +
      'Use action "call" with buffer, method, and optional args to invoke a method on an open buffer.',
    promptSnippet: 'List open Texture buffers or call a structured method on an open buffer',
    parameters: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'call'] },
        openOnly: { type: 'boolean', description: 'list: only include currently open buffers (default true).' },
        buffer: { type: 'string', description: 'call: the buffer id, such as "browser:pane" or "usage".' },
        method: { type: 'string', description: 'call: the method name advertised by that buffer.' },
        args: { type: 'object', description: 'call: optional JSON arguments for the method.' },
      },
    },
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const answer = await ctx.ui.input(question, JSON.stringify(params ?? {}));
      if (typeof answer !== 'string') throw Error('Texture did not answer.');
      const { error, result } = JSON.parse(answer);
      if (error) throw Error(error);
      const text = typeof result === 'string' ? result : JSON.stringify(result ?? null, null, 2);
      return {
        content: [{ type: 'text', text }],
        details: { action: params?.action, buffer: params?.buffer, method: params?.method },
      };
    },
  });
}
