import {
  router,
  json,
  error,
  requireAuth,
  requireRole,
  roles,
  db,
  storage,
  notifications,
  email,
  isEmailError,
} from '@appdeploy/sdk';

type Profile = {
  userId: string;
  name: string;
  phone: string;
  institution: string;
  location: string;
  email?: string;
  profilePhotoPath?: string;
};

type AdminSettings = { id: string; userId: string; email: string; activatedAt: string };

type Order = {
  id: string;
  reference: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  institution: string;
  location: string;
  printMode: string;
  copies: number;
  pages: string;
  paperSize: string;
  sides: string;
  notes: string;
  fileName: string;
  filePath: string;
  status: string;
  createdAt: string;
};

const profileTable = 'gcs_profiles';
const orderTable = 'gcs_orders';
const adminSettingsTable = 'gcs_admin_settings';
const ADMIN_EMAIL = 'dewivo.org@gmail.com';
const APP_URL = 'https://print-online-rnqbnz.v2.appdeploy.ai/';
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 70);
const ref = () =>
  'GCS-' +
  Date.now().toString(36).toUpperCase() +
  '-' +
  Math.random().toString(36).slice(2, 6).toUpperCase();

async function findProfile(userId: string) {
  const page = await db.list<Profile>(profileTable, { limit: 100, appdeploy_system_id: true });
  const item = page.items.find(p => p.userId === userId);
  if (!item) return { profile: null as Profile | null, dbId: null as string | null };
  const [profile] = await db.get<Profile>(profileTable, [item.__appdeploy_ddb_id]);
  return { profile, dbId: item.__appdeploy_ddb_id };
}

async function findAdminAccount() {
  const [settings] = await db.get<AdminSettings>(adminSettingsTable, ['primary-admin']);
  return settings || null;
}

async function findOrder(reference: string) {
  const page = await db.list<Order>(orderTable, { limit: 100, appdeploy_system_id: true });
  const item = page.items.find(o => o.reference === reference || o.id === reference);
  if (!item) return { order: null as Order | null, dbId: null as string | null };
  const [order] = await db.get<Order>(orderTable, [item.__appdeploy_ddb_id]);
  return { order, dbId: item.__appdeploy_ddb_id };
}

export const handler = router({
  'GET /api/_healthcheck': [
    async () => json({ message: 'Print Online API ready' }),
  ],
  'GET /api/profile': [
    requireAuth(),
    async ctx => {
      const { profile } = await findProfile(ctx.user!.userId);
      let profilePhotoUrl: string | null = null;
      if (profile?.profilePhotoPath) {
        const [signed] = await storage.url([profile.profilePhotoPath]);
        profilePhotoUrl = signed?.url || null;
      }
      const publicProfile = profile ? { userId: profile.userId, name: profile.name, phone: profile.phone, institution: profile.institution, location: profile.location, email: profile.email } : null;
      return json({ profile: publicProfile, profilePhotoUrl });
    },
  ],
  'PUT /api/profile': [
    requireAuth(),
    async ctx => {
      const b = ctx.body as Partial<Profile> & {
        photoData?: string;
        photoType?: string;
      };
      if (!b.name?.trim() || !b.phone?.trim() || !b.institution?.trim())
        return error('Name, WhatsApp number and institution are required.', 400);

      const { profile: existing, dbId } = await findProfile(ctx.user!.userId);
      let profilePhotoPath = existing?.profilePhotoPath;
      if (b.photoData) {
        if (b.photoData.length > 5600000)
          return error('Profile photo must be smaller than 4 MB.', 413);
        const match = String(b.photoData).match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!match)
          return error('Please upload a JPG, PNG or WebP profile photo.', 400);
        const extension = match[1] === 'image/png' ? 'png' : match[1] === 'image/webp' ? 'webp' : 'jpg';
        const nextPath = 'profiles/' + safe(ctx.user!.userId) + '/profile-' + Date.now() + '.' + extension;
        const [saved] = await storage.write([{
          path: nextPath,
          content: match[2],
          contentType: match[1],
        }]);
        if (!saved) return error('Profile photo upload failed. Please try again.', 500);
        if (profilePhotoPath) await storage.delete([profilePhotoPath]);
        profilePhotoPath = nextPath;
      }

      const record: Profile = {
        userId: ctx.user!.userId,
        name: b.name.trim().slice(0, 120),
        phone: b.phone.trim().slice(0, 40),
        institution: b.institution.trim().slice(0, 120),
        location: (b.location || b.institution).trim().slice(0, 240),
        email: ctx.user!.email,
        profilePhotoPath,
      };
      if (dbId) {
        const [updated] = await db.update(profileTable, [{ id: dbId, record }]);
        if (!updated) return error('Profile could not be updated. Please try again.', 500);
      } else {
        const [created] = await db.tx.add(profileTable, [{ id: safe(ctx.user!.userId), ...record }]);
        if (!created) return error('Profile could not be created. Please try again.', 500);
      }
      let profilePhotoUrl: string | null = null;
      if (profilePhotoPath) {
        const [signed] = await storage.url([profilePhotoPath]);
        profilePhotoUrl = signed?.url || null;
      }
      return json({ profile: { userId: record.userId, name: record.name, phone: record.phone, institution: record.institution, location: record.location, email: record.email }, profilePhotoUrl });
    },
  ],
  'GET /api/orders': [
    requireAuth(),
    async ctx => {
      const { items } = await db.list<Order>(orderTable, { limit: 100 });
      const assignment = await roles.get();
      const canViewAll = assignment?.role === 'admin' && (ctx.user!.email || '').toLowerCase() === ADMIN_EMAIL;
      const visible = (canViewAll
        ? items
        : items.filter(o => o.userId === ctx.user!.userId)
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const [profiles] = await Promise.all([
        db.list<Profile>(profileTable, { limit: 100 }),
      ]);
      const profileByUser = new Map(profiles.items.map(p => [p.userId, p]));
      const paths = visible.flatMap(o => {
        const p = profileByUser.get(o.userId);
        return [o.filePath, p?.profilePhotoPath].filter(Boolean) as string[];
      });
      const signedFiles = paths.length ? await storage.url([...new Set(paths)]) : [];
      const urlByPath = new Map(signedFiles.map(item => [item.path, item.url]));
      return json({
        orders: visible.map(o => {
          const { filePath, ...publicOrder } = o;
          return {
            ...publicOrder,
            fileUrl: urlByPath.get(filePath) || null,
            customerPhotoUrl: urlByPath.get(profileByUser.get(o.userId)?.profilePhotoPath || '') || null,
          };
        }),
      });
    },
  ],
  'POST /api/orders': [
    requireAuth(),
    async ctx => {
      const b = ctx.body as {
        fileName?: string; fileData?: string; fileType?: string;
        institution?: string; location?: string; printMode?: string;
        copies?: number; pages?: string; paperSize?: string;
        sides?: string; notes?: string;
      };
      if (!b.fileName || !b.fileData || !b.institution || !b.printMode)
        return error('Please provide a document and complete the print preferences.', 400);
      if (String(b.fileData).length > 11500000)
        return error('The document is too large. Please upload a file under 8 MB.', 413);
      const { profile } = await findProfile(ctx.user!.userId);
      if (!profile) return error('Please save your profile before placing an order.', 400);
      const match = String(b.fileData).match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return error('The uploaded document could not be read.', 400);
      const reference = ref();
      const filePath =
        'orders/' + safe(ctx.user!.userId) + '/' + reference + '-' +
        String(b.fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
      const [saved] = await storage.write([{
        path: filePath,
        content: match[2],
        contentType: b.fileType || match[1] || 'application/octet-stream',
      }]);
      if (!saved) return error('Document upload failed. Please try again.', 500);
      const order: Order = {
        id: reference,
        reference,
        userId: ctx.user!.userId,
        customerName: profile.name,
        customerEmail: ctx.user!.email || profile.email || '',
        phone: profile.phone,
        institution: String(b.institution).slice(0, 120),
        location: String(b.location || b.institution).slice(0, 240),
        printMode: String(b.printMode),
        copies: Math.max(1, Math.min(500, Number(b.copies) || 1)),
        pages: String(b.pages || 'All pages'),
        paperSize: String(b.paperSize || 'A4'),
        sides: String(b.sides || 'Single-sided'),
        notes: String(b.notes || '').slice(0, 1000),
        fileName: String(b.fileName).slice(0, 160),
        filePath,
        status: 'Received',
        createdAt: new Date().toISOString(),
      };
      const [id] = await db.tx.add(orderTable, [{ ...order, id: reference }]);
      if (!id) {
        await storage.delete([filePath]);
        return error('Order could not be saved. Please try again.', 500);
      }
      const adminAccount = await findAdminAccount();
      const emailRows = [
        { label: 'Order reference', value: reference },
        { label: 'Customer', value: order.customerName },
        { label: 'WhatsApp number', value: order.phone },
        { label: 'Institution', value: order.institution },
        { label: 'Delivery location', value: order.location },
        { label: 'Document', value: order.fileName },
        { label: 'Printing', value: order.printMode },
        { label: 'Copies', value: String(order.copies) },
        { label: 'Pages', value: order.pages },
        { label: 'Paper size', value: order.paperSize },
        { label: 'Sides', value: order.sides },
        { label: 'Instructions', value: order.notes || 'None' },
      ];
      try {
        if (adminAccount) {
          await email.sendToUser({
            userId: adminAccount.userId,
            subject: 'New Print Online order: ' + reference,
            heading: 'A new print order has been received',
            rows: emailRows,
            button: { label: 'Open Admin Desk', url: APP_URL },
            idempotencyKey: 'print-order-admin:' + reference,
          });
        } else {
          await email.notifyOwner({
            subject: 'New Print Online order: ' + reference,
            heading: 'A new print order has been received',
            rows: emailRows,
            button: { label: 'Open Print Online', url: APP_URL },
            idempotencyKey: 'print-order:' + reference,
          });
        }
      } catch (e) {
        console.warn('New order admin email failed', isEmailError(e) ? e.code : e);
      }
      try {
        await notifications.sendToTopic({
          topic: 'gcs-staff-orders',
          notification: {
            title: 'New print order received',
            body: reference + ' · ' + order.customerName + ' · ' + order.fileName,
            url: '/#admin',
          },
          data: { orderId: reference },
        });
      } catch (e) {
        console.warn('New order staff notification failed', e);
      }
      return json({ order: { ...order, fileUrl: null } }, 201);
    },
  ],
  'GET /api/my-role': [
    requireAuth(),
    async () => { const assignment = await roles.get(); return json({ isStaff: Boolean(assignment), role: assignment?.role || null }); },
  ],
  'POST /api/admin/notifications/subscribe': [
    requireAuth(),
    requireRole('staff'),
    async ctx => {
      await notifications.subscribeTopic({
        userIds: [ctx.user!.userId],
        topic: 'gcs-staff-orders',
      });
      return json({ ok: true });
    },
  ],
  'PUT /api/admin/orders/:id': [
    requireAuth(),
    requireRole('admin'),
    async ctx => {
      const assignment = await roles.get();
      if (assignment?.role !== 'admin' || (ctx.user!.email || '').toLowerCase() !== ADMIN_EMAIL) return error('Admin access is restricted to the dedicated Good Choice administrator account.', 403);
      const b = ctx.body as { status?: string };
      const allowed = [
        'Received', 'Reviewing File', 'Printing', 'Ready',
        'Out for Delivery', 'Completed',
      ];
      if (!b.status || !allowed.includes(b.status))
        return error('Invalid order status.', 400);
      const { order, dbId } = await findOrder(ctx.params.id);
      if (!order || !dbId) return error('Order not found.', 404);
      const updated = { ...order, status: b.status };
      const [saved] = await db.update(orderTable, [{ id: dbId, record: updated }]);
      if (!saved) return error('Order status could not be saved. Please try again.', 500);
      try {
        await notifications.send({
          userIds: [order.userId],
          notification: {
            title: 'Print order update',
            body: order.reference + ' is now: ' + b.status,
          },
          data: { orderId: order.id },
        });
      } catch (e) {
        console.warn('Order status notification failed', e);
      }
      return json({ order: updated });
    },
  ],
  'GET /api/admin/orders/:id/file': [
    requireAuth(),
    requireRole('admin'),
    async ctx => {
      const assignment = await roles.get();
      if (assignment?.role !== 'admin' || (ctx.user!.email || '').toLowerCase() !== ADMIN_EMAIL) return error('Admin access is restricted to the dedicated Good Choice administrator account.', 403);
      const { order } = await findOrder(ctx.params.id);
      if (!order) return error('Order not found.', 404);
      const [stored] = await storage.read([order.filePath]);
      return json({ file: stored?.content || null, fileName: order.fileName });
    },
  ],
  'POST /api/admin/invite': [
    requireAuth(),
    requireRole('owner'),
    async () => {
      try {
        const invite = await roles.invite({
          email: ADMIN_EMAIL,
          role: 'admin',
          joinPath: '#/join',
        });
        return json({
          emailed: invite.emailed,
          joinUrl: invite.emailed ? null : invite.joinUrl,
          email: ADMIN_EMAIL,
        });
      } catch (e) {
        return error('Could not invite the dedicated admin account.', 400);
      }
    },
  ],
  'POST /api/admin/join': [
    requireAuth(),
    async ctx => {
      const b = ctx.body as { code?: string };
      if (!b.code) return error('Invitation code is required.', 400);
      if ((ctx.user!.email || '').toLowerCase() !== ADMIN_EMAIL)
        return error('This invitation is reserved for ' + ADMIN_EMAIL + '.', 403);
      try {
        await roles.acceptInvite({ code: b.code });
        const [existing] = await db.get<AdminSettings>(adminSettingsTable, ['primary-admin']);
        const record: AdminSettings = {
          id: 'primary-admin',
          userId: ctx.user!.userId,
          email: ADMIN_EMAIL,
          activatedAt: new Date().toISOString(),
        };
        if (existing) {
          await db.update(adminSettingsTable, [{ id: 'primary-admin', record }]);
        } else {
          await db.tx.add(adminSettingsTable, [record]);
        }
        return json({ ok: true, role: 'admin' });
      } catch (e) {
        return error('Admin invitation could not be accepted. Please open the invitation email while signed in as ' + ADMIN_EMAIL + '.', 400);
      }
    },
  ],
  'POST /api/admin/orders/:id/notify': [
    requireAuth(),
    requireRole('admin'),
    async ctx => {
      const assignment = await roles.get();
      if (assignment?.role !== 'admin' || (ctx.user!.email || '').toLowerCase() !== ADMIN_EMAIL) return error('Admin access is restricted to the dedicated Good Choice administrator account.', 403);
      const { order } = await findOrder(ctx.params.id);
      if (!order) return error('Order not found.', 404);
      try {
        await notifications.send({
          userIds: [order.userId],
          notification: {
            title: 'Print order update',
            body: order.reference + ' is now: ' + order.status,
          },
          data: { orderId: order.id },
        });
      } catch (e) {
        console.warn('Customer push notification failed', e);
      }
      try {
        await email.sendToUser({
          userId: order.userId,
          subject: 'Update on your Good Choice print order ' + order.reference,
          paragraphs: [
            'Your order status is now: ' + order.status + '.',
            'Document: ' + order.fileName,
            'Thank you for choosing Good Choice Stationery.',
          ],
          button: { label: 'View my order', url: APP_URL },
          idempotencyKey: 'print-order-customer-status:' + order.reference + ':' + order.status,
        });
      } catch (e) {
        console.warn('Customer status email skipped', isEmailError(e) ? e.code : e);
      }
      return json({ ok: true });
    },
  ],
});

export const cleanupExpiredDocuments = async (event: {
  type: 'cron';
  name: string;
  scheduledTime: string;
}) => {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let nextToken: string | undefined;
  let pages = 0;

  do {
    const page = await db.list<Order & { fileExpired?: boolean; fileDeletedAt?: string }>(
      orderTable,
      { limit: 100, nextToken, appdeploy_system_id: true },
    );
    const expired = page.items.filter(item =>
      Boolean(item.filePath) && Date.parse(item.createdAt) < cutoff,
    );

    if (expired.length) {
      const results = await storage.delete(expired.map(item => item.filePath));
      const updates = expired.flatMap((item, index) =>
        results[index]
          ? [{
              id: item.__appdeploy_ddb_id,
              record: {
                filePath: undefined,
                fileExpired: true,
                fileDeletedAt: new Date().toISOString(),
              },
            }]
          : [],
      );
      if (updates.length) {
        await db.tx.update(orderTable, updates, { patch: true });
      }
    }

    nextToken = page.nextToken;
    pages += 1;
  } while (nextToken && pages < 20);

  return { statusCode: 200 };
};
