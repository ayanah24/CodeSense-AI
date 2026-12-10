import { jest } from '@jest/globals';

const mockUpsert = jest.fn().mockResolvedValue({});
const mockDeleteAll = jest.fn().mockResolvedValue({});
const mockNamespace = jest.fn(() => ({
  upsert: mockUpsert,
  deleteAll: mockDeleteAll,
}));
const mockGenerateEmbeddings = jest.fn();
const mockFetchRepoFileTree = jest.fn();
const mockFetchFileContent = jest.fn();
const mockChunkCode = jest.fn();
const mockUserFindById = jest.fn();

jest.unstable_mockModule('../src/config/pineconeClient.js', () => ({
  index: { namespace: mockNamespace },
  pinecone: {},
}));

jest.unstable_mockModule('../src/services/embeddingService.js', () => ({
  generateEmbedding: jest.fn(),
  generateEmbeddings: mockGenerateEmbeddings,
}));

jest.unstable_mockModule('../src/services/githubRepoService.js', () => ({
  fetchRepoFileTree: mockFetchRepoFileTree,
  fetchFileContent: mockFetchFileContent,
}));

jest.unstable_mockModule('../src/services/codeChunker.js', () => ({
  chunkCode: mockChunkCode,
}));

jest.unstable_mockModule('../src/models/User.js', () => ({
  default: { findById: mockUserFindById },
}));

const { upsertChunks } = await import('../src/services/pineconeService.js');
const { indexRepo } = await import('../src/services/indexingService.js');

describe('Pinecone upsert & indexing count shape', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('upsertChunks returns { total: 0 } when chunks array is empty', async () => {
    const result = await upsertChunks('repo-1', []);
    expect(result).toEqual({ total: 0 });
    expect(mockGenerateEmbeddings).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  test('upsertChunks returns { total: 0 } when chunks is null/undefined', async () => {
    expect(await upsertChunks('repo-1', null)).toEqual({ total: 0 });
    expect(await upsertChunks('repo-1', undefined)).toEqual({ total: 0 });
  });

  test('upsertChunks returns { total: N } for non-empty chunks', async () => {
    mockGenerateEmbeddings.mockResolvedValue([[0.1, 0.2], [0.3, 0.4]]);
    const chunks = [
      { id: 'c1', filePath: 'a.js', startLine: 1, endLine: 5, language: 'js', content: 'a' },
      { id: 'c2', filePath: 'b.js', startLine: 1, endLine: 5, language: 'js', content: 'b' },
    ];

    const result = await upsertChunks('repo-1', chunks);
    expect(result).toEqual({ total: 2 });
    expect(mockNamespace).toHaveBeenCalledWith('repo-1');
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });

  test('indexRepo extracts numeric chunksIndexed from upsertChunks result', async () => {
    mockUserFindById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ githubAccessToken: 'enc-token' }),
    });
    mockFetchRepoFileTree.mockResolvedValue([{ path: 'src/index.js' }]);
    mockFetchFileContent.mockResolvedValue('console.log(1);');
    mockChunkCode.mockReturnValue([
      { id: 'c1', filePath: 'src/index.js', startLine: 1, endLine: 1, language: 'js', content: 'console.log(1);' },
    ]);
    mockGenerateEmbeddings.mockResolvedValue([[0.5, 0.6]]);

    const stats = await indexRepo('repo-123', 'owner/repo', 'user-1');

    expect(stats).toEqual({
      filesProcessed: 1,
      chunksIndexed: 1,
    });
    expect(typeof stats.chunksIndexed).toBe('number');
  });

  test('indexRepo returns numeric chunksIndexed = 0 when chunking produces 0 chunks', async () => {
    mockUserFindById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ githubAccessToken: 'enc-token' }),
    });
    mockFetchRepoFileTree.mockResolvedValue([{ path: 'empty.js' }]);
    mockFetchFileContent.mockResolvedValue('   ');
    mockChunkCode.mockReturnValue([]);

    const stats = await indexRepo('repo-123', 'owner/repo', 'user-1');

    expect(stats).toEqual({
      filesProcessed: 1,
      chunksIndexed: 0,
    });
    expect(typeof stats.chunksIndexed).toBe('number');
  });
});
