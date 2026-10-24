import type { Message } from '@dealership/database';
import type { ChatMessage, ChatVehicle } from '@dealership/types';

/** Roles a customer may see; tool and system messages stay internal. */
export const CUSTOMER_VISIBLE_ROLES = ['USER', 'ASSISTANT', 'HUMAN_AGENT'] as const;

export const toChatMessage = (row: Message): ChatMessage => {
  const vehicles = (row.metadata as { vehicles?: ChatVehicle[] } | null)?.vehicles;
  return {
    id: row.id,
    role: row.role as ChatMessage['role'],
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    ...(row.role === 'ASSISTANT' && vehicles?.length && { vehicles }),
  };
};
