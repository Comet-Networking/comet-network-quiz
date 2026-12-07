import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  deleteQuiz,
  listQuizzes,
  loadQuiz,
  QuizError,
  saveQuiz,
  updateQuiz,
  validateQuiz,
  type Quiz,
} from '../src/server/quizzes';

function makeQuiz(overrides: Partial<Quiz> = {}): Quiz {
  return {
    id: 'sample-quiz',
    title: 'Sample Quiz',
    questions: [
      {
        id: 'q1',
        prompt: 'Which protocol assigns IP addresses dynamically?',
        choices: ['DHCP', 'DNS', 'ICMP', 'ARP'],
        correctChoice: 0,
      },
    ],
    ...overrides,
  };
}

async function expectQuizError(
  promise: Promise<unknown>,
  status: 400 | 404 | 409,
) {
  try {
    await promise;
    throw new Error(`Expected QuizError(${String(status)})`);
  } catch (error) {
    expect(error).toBeInstanceOf(QuizError);
    if (error instanceof QuizError) {
      expect(error.status).toBe(status);
    }
  }
}

describe('quizzes', () => {
  let tempPath = '';
  let tempDirUrl = new URL('file:///tmp/');

  beforeEach(async () => {
    tempPath = await mkdtemp(join(tmpdir(), 'comet-quizzes-'));
    tempDirUrl = pathToFileURL(`${tempPath}/`);
  });

  afterEach(async () => {
    if (tempPath) {
      await rm(tempPath, { recursive: true, force: true });
    }
  });

  it('validates shipped starter quizzes in quizzes/', async () => {
    const summaries = await listQuizzes();
    expect(summaries.length).toBeGreaterThanOrEqual(3);
    expect(summaries.some((q) => q.id === 'network-basics')).toBe(true);
    expect(summaries.some((q) => q.id === 'quiz.schema')).toBe(false);

    for (const summary of summaries) {
      const loaded = await loadQuiz(summary.id);
      expect(loaded.title).toBe(summary.title);
      expect(loaded.questions.length).toBe(summary.questionCount);
    }
  });

  it('validates quiz payloads against quiz.schema.yaml', () => {
    expect(() => {
      validateQuiz(makeQuiz());
    }).not.toThrow();

    expect(() => {
      validateQuiz({ id: 'bad', title: '', questions: [] });
    }).toThrow(QuizError);

    expect(() => {
      validateQuiz({
        ...makeQuiz(),
        extraField: true,
      });
    }).toThrow(QuizError);

    expect(() => {
      validateQuiz(
        makeQuiz({
          questions: [
            {
              id: 'q1',
              prompt: 'Out of bounds choice',
              choices: ['A', 'B', 'C', 'D'],
              correctChoice: 4,
            },
          ],
        }),
      );
    }).toThrow(QuizError);
  });

  it('rejects invalid or traversal quiz IDs with 400', async () => {
    await expectQuizError(loadQuiz('../package', tempDirUrl), 400);
    await expectQuizError(loadQuiz('bad id', tempDirUrl), 400);
    await expectQuizError(deleteQuiz('foo.yaml', tempDirUrl), 400);
  });

  it('saves, lists, loads, updates, and deletes quizzes in an isolated directory', async () => {
    const beta = makeQuiz({ id: 'beta-quiz', title: 'Beta Quiz' });
    const alpha = makeQuiz({ id: 'alpha-quiz', title: 'Alpha Quiz' });

    await saveQuiz(beta, tempDirUrl);
    await saveQuiz(alpha, tempDirUrl);

    // Non-quiz and corrupt YAML files should be skipped safely.
    await writeFile(join(tempPath, 'quiz.schema.yaml'), 'title: ignored\n');
    await writeFile(join(tempPath, 'broken.yaml'), 'id: broken\ntitle: ""\n');
    await writeFile(join(tempPath, 'notes.txt'), 'not yaml');

    const summaries = await listQuizzes(tempDirUrl);
    expect(summaries).toEqual([
      { id: 'alpha-quiz', title: 'Alpha Quiz', questionCount: 1 },
      { id: 'beta-quiz', title: 'Beta Quiz', questionCount: 1 },
    ]);

    const loaded = await loadQuiz('alpha-quiz', tempDirUrl);
    expect(loaded).toEqual(alpha);

    // Duplicate save throws 409.
    await expectQuizError(saveQuiz(alpha, tempDirUrl), 409);

    // Update succeeds when ID matches, rejects mismatched or missing IDs.
    const updated = makeQuiz({
      id: 'alpha-quiz',
      title: 'Alpha Quiz v2',
    });
    await updateQuiz('alpha-quiz', updated, tempDirUrl);
    expect((await loadQuiz('alpha-quiz', tempDirUrl)).title).toBe(
      'Alpha Quiz v2',
    );

    await expectQuizError(
      updateQuiz('alpha-quiz', makeQuiz({ id: 'other-id' }), tempDirUrl),
      400,
    );
    await expectQuizError(
      updateQuiz('missing-id', makeQuiz({ id: 'missing-id' }), tempDirUrl),
      404,
    );

    // Delete removes the file and subsequent load/delete returns 404.
    await deleteQuiz('alpha-quiz', tempDirUrl);
    await expectQuizError(loadQuiz('alpha-quiz', tempDirUrl), 404);
    await expectQuizError(deleteQuiz('alpha-quiz', tempDirUrl), 404);
  });

  it('returns an empty list when the quizzes directory does not exist', async () => {
    const missingUrl = pathToFileURL(join(tempPath, 'does-not-exist/'));
    expect(await listQuizzes(missingUrl)).toEqual([]);
  });
});
