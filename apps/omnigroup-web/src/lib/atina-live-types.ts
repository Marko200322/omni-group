export type AtinaMeUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  planSlug?: string | null;
};

export type AtinaTaskItem = {
  id: string;
  name: string;
  status: string;
  type: string;
  createdAt?: string;
};

export type AtinaNotificationItem = {
  id: string;
  title: string;
  message?: string;
  isRead: boolean;
  createdAt?: string;
};

export type AtinaDashboardLive = {
  me: AtinaMeUser | null;
  tasks: AtinaTaskItem[];
  tasksTotal: number;
  notifications: AtinaNotificationItem[];
  workflowStats: {
    total: number;
    completed: number;
    failed: number;
    running: number;
  } | null;
  errors: string[];
};

export type AtinaAdminOverview = {
  users?: { total?: number; active?: number };
  subscriptions?: { total?: number; active?: number };
  payments?: {
    total?: number;
    totalRevenue?: number;
    recordedTotal?: number;
    recordedRevenue?: number;
  };
  tasks?: { total?: number; failed?: number };
  logs?: { last24h?: number };
  workflowTemplatesExecutionSummary?: {
    totalRuns?: number;
    completedRuns?: number;
    failedRuns?: number;
    successRate?: number;
  };
  workflowTemplateAlerts?: {
    total?: number;
    critical?: number;
  };
  workflowTemplatesExecutionTrend7d?: Array<{
    date: string;
    totalRuns?: number;
    completedRuns?: number;
    failedRuns?: number;
    successRate?: number;
  }>;
  modules?: Array<{ name: string; slug: string; version?: string; isCore?: boolean }>;
};

export type AtinaAdminPayment = {
  id: string;
  user_id: string;
  amount: number | string;
  currency: string;
  status: string;
  provider: string;
  description?: string | null;
  metadata?: Record<string, unknown> | string | null;
  email?: string;
  user_name?: string;
  created_at?: string;
  updated_at?: string;
};

export type AtinaInviteClientResult = {
  id: string;
  email: string;
  name: string;
  role: string;
  planSlug: string;
  loginUrl: string;
  temporaryPassword: string | null;
};

export type AtinaFulfillmentJob = {
  id: string;
  paymentId: string;
  deliverableId: string | null;
  planSlug: string | null;
  purchaseType: 'deliverable' | 'platform_plan';
  status: 'pending' | 'running' | 'completed' | 'failed';
  reviewStatus: 'pending_review' | 'approved' | 'rejected';
  reviewNotes?: string | null;
  clientVisible: boolean;
  error: string | null;
  publicUrl: string | null;
  projectId: string | null;
  /** Industry slug from checkout/matrix — null when never provided. */
  industryCategory?: string | null;
  /** Machine-checkable document substance metrics (when computed at fulfillment). */
  documentQuality?: {
    sectionCount: number;
    totalBodyChars: number;
    minSectionBodyChars: number;
    checklistOrMilestoneHits: number;
    clientNamePresent: boolean;
    industryPresent: boolean;
    bundleDocs?: number;
  } | null;
  documentSubstanceOk?: boolean | null;
  artifacts: Array<{ type: string; filename: string; downloadLabel?: string }>;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type AtinaClientSite = {
  id: string;
  slug: string;
  title: string;
  tagline?: string | null;
  siteType?: string;
  status: string;
  publicUrl?: string;
  publishedAt?: string | null;
  customDomain?: string | null;
  customDomainVerified?: boolean;
  /** Website subscription sites can be served on the client's own domain. */
  customDomainEligible?: boolean;
};
