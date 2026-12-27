'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ClientAiAssistant } from '@/components/platform/ClientAiAssistant';
import { isClientDomainHost } from '@/lib/client-domain-host';

const HIDDEN = /^\/(admin|dev|login|register|forgot-password|reset-password|sites|client-domain)(\/|$)/;

/** Ask OMI on marketing + portal. Hidden on auth/admin/client sites, including sites on a client's own domain. */
export function AtinaAssistantHost() {
  const pathname = usePathname() ?? '';
  const [onClientDomain, setOnClientDomain] = useState(false);
  useEffect(() => {
    setOnClientDomain(isClientDomainHost(window.location.hostname));
  }, []);
  if (HIDDEN.test(pathname) || onClientDomain) return null;
  return <ClientAiAssistant userName={undefined} />;
}
