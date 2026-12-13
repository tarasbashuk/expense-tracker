/** JSON format v2: scalar model rows plus explicit relation records. */
export async function readBackupData(prisma) {
  return prisma.$transaction(
    async (tx) => {
      const users = await tx.user.findMany();
      const settings = await tx.settings.findMany();
      const merchantCategoryRules = await tx.merchantCategoryRule.findMany();
      const customCategories = await tx.customCategory.findMany();
      const tags = await tx.tag.findMany();
      const taggedTransactions = await tx.transaction.findMany({
        include: { tags: { select: { id: true } } },
      });
      const taggedTemplates = await tx.quickTransactionTemplate.findMany({
        include: { tags: { select: { id: true } } },
      });
      const transactionTags = taggedTransactions.flatMap((row) =>
        row.tags.map((tag) => ({ transactionId: row.id, tagId: tag.id })),
      );
      const templateTags = taggedTemplates.flatMap((row) =>
        row.tags.map((tag) => ({ templateId: row.id, tagId: tag.id })),
      );
      const transactions = taggedTransactions.map(
        ({ tags: _tags, ...row }) => row,
      );
      const quickTransactionTemplates = taggedTemplates.map(
        ({ tags: _tags, ...row }) => row,
      );

      return {
        customCategories,
        users,
        transactions,
        settings,
        merchantCategoryRules,
        quickTransactionTemplates,
        tags,
        transactionTags,
        templateTags,
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 120000 },
  );
}

export function validateBackupData(data) {
  if (
    !data ||
    !['users', 'transactions', 'settings'].every((key) =>
      Array.isArray(data[key]),
    )
  ) {
    throw new Error('Invalid backup: missing core models');
  }

  for (const key of [
    'customCategories',
    'merchantCategoryRules',
    'quickTransactionTemplates',
    'tags',
    'transactionTags',
    'templateTags',
  ]) {
    if (data[key] !== undefined && !Array.isArray(data[key]))
      throw new Error(`Invalid backup: ${key}`);
  }

  const hasTags = ['tags', 'transactionTags', 'templateTags'].some(
    (key) => data[key] !== undefined,
  );

  if (
    hasTags &&
    !['tags', 'transactionTags', 'templateTags'].every((key) =>
      Array.isArray(data[key]),
    )
  ) {
    throw new Error('Incomplete tag backup');
  }

  const tags = new Map((data.tags || []).map((tag) => [tag.id, tag]));
  const users = new Set(data.users.map((user) => user.clerkUserId));

  const customCategories = new Map(
    (data.customCategories || []).map((category) => [
      `custom:${category.id}`,
      category,
    ]),
  );

  for (const category of customCategories.values()) {
    if (!users.has(category.userId)) throw new Error('Invalid category owner');
  }

  for (const row of [
    ...data.transactions,
    ...(data.quickTransactionTemplates || []),
  ]) {
    if (typeof row.category !== 'string' || !row.category.startsWith('custom:'))
      continue;

    const category = customCategories.get(row.category);

    if (
      !category ||
      category.userId !== row.userId ||
      category.type !== row.type
    )
      throw new Error('Invalid custom category relation');
  }

  for (const tag of tags.values()) {
    if (!users.has(tag.userId)) throw new Error('Invalid tag owner');
  }

  for (const [links, rows, idKey] of [
    [data.transactionTags || [], data.transactions, 'transactionId'],
    [
      data.templateTags || [],
      data.quickTransactionTemplates || [],
      'templateId',
    ],
  ]) {
    const owners = new Map(rows.map((row) => [row.id, row.userId]));
    const counts = new Map();
    const pairs = new Set();

    for (const link of links) {
      const owner = owners.get(link[idKey]);
      const pair = `${link[idKey]}:${link.tagId}`;

      if (!owner || tags.get(link.tagId)?.userId !== owner || pairs.has(pair))
        throw new Error('Invalid tag relation');

      pairs.add(pair);
      counts.set(link[idKey], (counts.get(link[idKey]) || 0) + 1);

      if (counts.get(link[idKey]) > 2) throw new Error('Too many tags');
    }
  }

  const series = new Map();

  for (const row of data.transactions) {
    if (
      (row.isLastDayOfMonth !== undefined &&
        typeof row.isLastDayOfMonth !== 'boolean') ||
      (row.dayOfMonth != null &&
        (!Number.isInteger(row.dayOfMonth) ||
          row.dayOfMonth < 1 ||
          row.dayOfMonth > 31))
    ) {
      throw new Error('Invalid monthly recurrence rule');
    }

    const metadata = [
      row.recurringSeriesId,
      row.recurrenceEndMode,
      row.recurringPaymentCount,
      row.recurringPaymentNumber,
    ];

    // Legacy backups predate series metadata and remain restorable.
    if (metadata.every((value) => value == null)) continue;

    if (
      typeof row.recurringSeriesId !== 'string' ||
      !row.recurringSeriesId ||
      !['never', 'count', 'date'].includes(row.recurrenceEndMode) ||
      !Number.isInteger(row.recurringPaymentNumber) ||
      row.recurringPaymentNumber < 1
    ) {
      throw new Error('Invalid recurring series metadata');
    }

    if (row.recurrenceEndMode === 'count') {
      if (
        !Number.isInteger(row.recurringPaymentCount) ||
        row.recurringPaymentCount < row.recurringPaymentNumber ||
        row.recurringPaymentCount > 1200
      ) {
        throw new Error('Invalid recurring payment count');
      }
    } else if (row.recurringPaymentCount != null) {
      throw new Error('Unexpected recurring payment count');
    }

    const schedule = JSON.stringify([
      row.userId,
      row.recurrenceEndMode,
      row.isLastDayOfMonth ?? false,
      row.dayOfMonth ?? null,
      row.recurringPaymentCount ?? null,
      row.isRecurring,
      row.recurringEndDate
        ? new Date(row.recurringEndDate).toISOString()
        : null,
    ]);
    const group = series.get(row.recurringSeriesId) ?? {
      schedule,
      numbers: new Set(),
    };

    if (
      !users.has(row.userId) ||
      group.schedule !== schedule ||
      group.numbers.has(row.recurringPaymentNumber)
    ) {
      throw new Error('Inconsistent recurring series');
    }

    group.numbers.add(row.recurringPaymentNumber);
    series.set(row.recurringSeriesId, group);
  }

  return data;
}

const restoreDates = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      ['date', 'createdAt', 'updatedAt', 'recurringEndDate', 'hiddenUntil'].includes(key) &&
      value
        ? new Date(value)
        : value,
    ]),
  );

export async function restoreBackupData(prisma, data) {
  validateBackupData(data);

  await prisma.$transaction(
    async (tx) => {
      for (const model of [
        'customCategory',
        'tag',
        'quickTransactionTemplate',
        'merchantCategoryRule',
        'transaction',
        'settings',
        'user',
      ]) {
        await tx[model].deleteMany();
      }

      for (const [model, key] of [
        ['user', 'users'],
        ['customCategory', 'customCategories'],
        ['settings', 'settings'],
        ['transaction', 'transactions'],
        ['merchantCategoryRule', 'merchantCategoryRules'],
        ['quickTransactionTemplate', 'quickTransactionTemplates'],
        ['tag', 'tags'],
      ]) {
        const rows = data[key] || [];

        for (let offset = 0; offset < rows.length; offset += 100) {
          await tx[model].createMany({
            data: rows.slice(offset, offset + 100).map(restoreDates),
          });
        }
      }

      for (const [links, model, idKey] of [
        [data.transactionTags || [], 'transaction', 'transactionId'],
        [data.templateTags || [], 'quickTransactionTemplate', 'templateId'],
      ]) {
        for (const link of links) {
          await tx[model].update({
            where: { id: link[idKey] },
            data: { tags: { connect: { id: link.tagId } } },
          });
        }
      }
    },
    { timeout: 120000 },
  );
}
