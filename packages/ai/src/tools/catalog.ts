import { z } from 'zod';
import { defineTool, ToolError } from './define-tool.js';
import { CLOSING_TOOLS_LIST } from './closing.js';
import { DEAL_TOOLS_LIST } from './deals.js';
import { OFFER_TOOLS_LIST } from './offers.js';
import { requestHumanHandoff } from './handoff.js';
import { INVENTORY_TOOLS_LIST } from './inventory.js';
import { SALES_ACTION_TOOLS_LIST } from './sales.js';
import { SERVICE_TOOLS_LIST } from './service.js';

/** Hours, address and contact details: answers "when are you open?" without RAG (SPEC §25). */
export const getDealershipInfo = defineTool({
  name: 'getDealershipInfo',
  description:
    "Get the dealership's name, address, phone, email, website, time zone and the opening hours of the sales and service departments. Use it for questions about hours, location or how to reach the dealership.",
  input: z.object({}),
  handler: (_input, { context, services }) => services.dealership.getProfile(context),
});

/** Policies, warranty, financing and other documents (SPEC §20). Never inventory, prices or customer data. */
export const searchKnowledge = defineTool({
  name: 'searchKnowledge',
  description:
    "Search the dealership's own documents and website (policies, warranty, financing, trade-ins, FAQs). Not for vehicle availability or prices: use the inventory tools for those. Questions may be in English or French; documents in either language are searched.",
  input: z.object({
    query: z.string().trim().min(2).max(500).describe("What to look for, in the customer's words"),
    topK: z
      .number()
      .int()
      .min(1)
      .max(8)
      .optional()
      .describe('How many passages to return (default 4)'),
  }),
  handler: async ({ query, topK }, { context, services, trace }) => {
    const matches = await services.knowledge.search(context, query, { topK: topK ?? 4 });
    trace({
      chunks: matches.map((match) => ({
        documentId: match.metadata.documentId,
        chunkIndex: match.metadata.chunkIndex,
        score: Math.round(match.score * 100) / 100,
      })),
    });
    if (!matches.length) throw new ToolError('NO_RELEVANT_KNOWLEDGE');
    return matches.map((match) => ({
      title: match.metadata.title,
      url: match.metadata.url,
      language: match.metadata.language,
      text: match.text,
      score: Math.round(match.score * 100) / 100,
    }));
  },
});

/** Tools every agent may use. */
export const COMMON_TOOLS = [getDealershipInfo, searchKnowledge, requestHumanHandoff];

/** Every tool the executor knows; each agent is bound to its own subset (see the graph). */
export const ALL_TOOLS = [
  ...new Set([
    ...COMMON_TOOLS,
    ...INVENTORY_TOOLS_LIST,
    ...SALES_ACTION_TOOLS_LIST,
    ...DEAL_TOOLS_LIST,
    ...OFFER_TOOLS_LIST,
    ...CLOSING_TOOLS_LIST,
    ...SERVICE_TOOLS_LIST,
  ]),
];
