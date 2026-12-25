import { adminEnterprisePatch } from '@/lib/admin-enterprise-bff';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, props: Params) {
  const params = await props.params;
  return adminEnterprisePatch(req, 'modules', params.id);
}
