import { getRecallQueue } from '../topics';

jest.mock('@/lib/api/auth', () => {
  const actual = jest.requireActual('@/lib/api/auth');
  return {
    ...actual,
    getAuthHeaders: jest.fn(async () => ({ Authorization: 'Bearer test-token' })),
  };
});

describe('getRecallQueue', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('fetches /api/v1/recall/queue and maps items with question and model_answer', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          topic_id: 'td-1',
          title: 'Definition and importance of technical drawing',
          subject: 'Technical Drawing',
          question: 'What is technical drawing?',
          model_answer: 'A precise visual language for communicating designs.',
          next_review_at: '2026-12-01T00:00:00Z',
        },
        {
          topic_id: 'incomplete-1',
          title: 'Incomplete topic',
          subject: 'Physics',
          question: null,
          model_answer: null,
          next_review_at: '2026-12-01T00:00:00Z',
        },
      ],
    });

    const items = await getRecallQueue();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toContain('/api/v1/recall/queue');
    expect(items).toEqual([
      {
        id: 'td-1',
        topic_id: 'td-1',
        topic_title: 'Definition and importance of technical drawing',
        subject: 'Technical Drawing',
        question: 'What is technical drawing?',
        model_answer: 'A precise visual language for communicating designs.',
        next_review_at: '2026-12-01T00:00:00Z',
      },
    ]);
  });

  it('deduplicates concurrent in-flight getRecallQueue requests', async () => {
    let resolveFetch!: (value: unknown) => void;
    (global.fetch as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const p1 = getRecallQueue();
    const p2 = getRecallQueue();

    await Promise.resolve();
    expect(global.fetch).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: true,
      json: async () => [
        {
          topic_id: 'bio-1',
          title: 'Cell theory',
          subject: 'Biology',
          question: 'Q?',
          model_answer: 'A.',
          next_review_at: '2026-12-01T00:00:00Z',
        },
      ],
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toHaveLength(1);
    expect(r2).toEqual(r1);
  });
});
