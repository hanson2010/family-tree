import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { readVisibleTree } from '@/lib/family-service';
import { errorResponse } from '@/lib/api-errors';
import { parseTreeEtag, toWire, treeEtag, type WireChanges, type WireTree } from '@/lib/tree-wire';
import type { ApiResponse } from '@/types';

/**
 * GET /api/tree - The persons and relationships the user can see, in one response (see
 * tree-wire.ts). The ETag names the store's version and the user. A request with an ETag in
 * If-None-Match gets 304 with no body while nothing changed, or only the changes since that
 * version (with `since`) when the store can tell them, or else the whole tree.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    const tree = await readVisibleTree(userId);
    const user = userId ? createHash('sha256').update(userId).digest('hex').slice(0, 12) : 'anon';
    const etag = treeEtag(tree.version, user);
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
    const held = request.headers.get('if-none-match');
    if (held === etag) return new NextResponse(null, { status: 304, headers });

    const wire = <T extends { createdBy: string }>(item: T) => toWire(item, userId);
    const from = parseTreeEtag(held);
    const changes = from && from.user === user ? tree.changesSince(from.version) : null;
    if (changes && from) {
      const data = {
        since: from.version,
        persons: changes.persons.map(wire),
        relationships: changes.relationships.map(wire),
        removedPersons: changes.removedPersons,
        removedRelationships: changes.removedRelationships,
      } as WireChanges;
      return NextResponse.json<ApiResponse<WireChanges>>({ success: true, data }, { headers });
    }

    const { persons, relationships } = tree.list();
    const data = { persons: persons.map(wire), relationships: relationships.map(wire) } as WireTree;
    return NextResponse.json<ApiResponse<WireTree>>({ success: true, data }, { headers });
  } catch (error) {
    return errorResponse(error, 'Failed to fetch the tree');
  }
}
