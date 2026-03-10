import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isLocalRequest } from '@/server/assistant/security';

export function proxy(request: NextRequest) {
  const isAllowed = isLocalRequest(request.headers.get('host'), request.headers.get('origin'));

  if (!isAllowed) {
    return new NextResponse('Acesso local apenas.', { status: 403 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/atelier/:path*', '/nova-core/:path*'],
};

