import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CloudantV1 } from '@ibm-cloud/cloudant'
import 'dotenv/config'

// CouchDB connection configuration
interface CouchDBConfig {
  url: string
  username?: string
  password?: string
  database: string
  enableGzipCompression?: boolean
}

// Base document interface for all Firn documents.
// Deliberately does NOT extend CloudantV1.Document: its `[propName: string]: any`
// index signature would leak into every document type and make `Omit<...>` collapse
// all properties to `any`, silently disabling typechecking of document literals.
// Our documents remain structurally assignable to CloudantV1.Document for API calls.
interface BaseDocument {
  _id: string
  _rev: string
}

interface ViewsDocument extends CloudantV1.Document {
  _id: string
  _rev?: string
  language?: string
  views: Record<string, unknown>
}

// Parse CLOUDANT_COMPRESSION environment variable
function parseCompressionEnv(): boolean | undefined {
  const envValue = process.env.CLOUDANT_COMPRESSION
  if (envValue === undefined) return undefined
  return envValue.toLowerCase() === 'true' || envValue === '1'
}

// Initialize Cloudant client
function createCloudantClient(config: CouchDBConfig): CloudantV1 {
  console.log('Creating Cloudant client with config:', {
    url: config.url,
    username: config.username ? '****** (set)' : '- (not set)',
    password: config.password ? '****** (set)' : '- (not set)',
    database: config.database,
    enableGzipCompression: config.enableGzipCompression ?? false
  })

  // Set environment variables for IBM Cloudant SDK
  process.env.CLOUDANT_URL = config.url
  if (config.username) {
    process.env.CLOUDANT_USERNAME = config.username
  }
  if (config.password) {
    process.env.CLOUDANT_PASSWORD = config.password
  }
  // Use COUCHDB_SESSION authentication for username/password
  if (config.username && config.password) {
    process.env.CLOUDANT_AUTH_TYPE = 'COUCHDB_SESSION'
  }

  // Create client using IBM Cloudant SDK pattern
  const client = CloudantV1.newInstance({})

  // Set gzip compression based on config (defaults to false if not specified)
  client.setEnableGzipCompression(config.enableGzipCompression ?? false)
  return client
}

/**
 * Generate a prefixed, timestamped CouchDB document ID.
 *
 * Format: `<prefix>-<base36 timestamp>-<10 random alphanumeric chars>`
 *
 * The prefix is sanitised to lowercase alphanumeric + hyphens.
 * The timestamp gives rough chronological ordering and the random
 * suffix avoids collisions even at high insert rates.
 */
export function generateCouchDocId(prefix: string): string {
  const safePrefix = prefix.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'doc'
  const timestamp = Date.now().toString(36)
  const random = (Math.random().toString(36).slice(4) + Math.random().toString(36).slice(4)).slice(0, 10)
  return `${safePrefix}-${timestamp}-${random}`
}

/* True when an error is a CouchDB document update conflict (HTTP 409). */
export function isCouchConflict(error: unknown): boolean {
  const err = error as { code?: number, status?: number, statusCode?: number } | null
  return err?.code === 409 || err?.status === 409 || err?.statusCode === 409
}

/* Letters that Unicode normalization does not split into a plain letter and an accent. */
const SLUG_TRANSLITERATIONS: Record<string, string> = {
  æ: 'ae', œ: 'oe', ø: 'o', ß: 'ss', đ: 'd', ð: 'd', þ: 'th',
  ł: 'l', ŋ: 'n', ŧ: 't', ħ: 'h', ı: 'i', μ: 'u'
}

/**
 * Generate a slug from a name string: the name reduced to `a-z`, `0-9` and single hyphens, plus a
 * random alphanumeric suffix to ensure uniqueness. Slugs are path segments, and server rendering
 * decodes a path before routing it, so a reserved character such as `?` would cut the address short.
 * Accented letters keep their base letter; a name with nothing usable yields the suffix alone.
 */
export function generateSlug(name: string): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/g, character => SLUG_TRANSLITERATIONS[character] ?? '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const suffix = Math.random().toString(36).substring(3, 10)
  return base ? `${base}-${suffix}` : suffix
}

// Database operations
export class CouchDBConnector {
  private client: CloudantV1
  public database: string

  constructor(config?: Partial<CouchDBConfig>) {
    // Merge config with environment variables
    const finalConfig: CouchDBConfig = {
      url: config?.url || process.env.CLOUDANT_URL || process.env.COUCHDB_URL || 'http://localhost:5984',
      username: config?.username || process.env.CLOUDANT_USERNAME,
      password: config?.password || process.env.CLOUDANT_PASSWORD,
      database: config?.database || process.env.CLOUDANT_DATABASE || 'firn',
      enableGzipCompression: config?.enableGzipCompression ?? parseCompressionEnv()
    }

    // Validate required configuration
    if (!finalConfig.url) {
      throw new Error('CLOUDANT_URL or COUCHDB_URL is required but not provided')
    }

    this.client = createCloudantClient(finalConfig)
    this.database = finalConfig.database
  }

  // Create a new instance with a different database
  withDatabase(databaseName: string): CouchDBConnector {
    return new CouchDBConnector({
      url: process.env.CLOUDANT_URL || process.env.COUCHDB_URL || 'http://localhost:5984',
      username: process.env.CLOUDANT_USERNAME,
      password: process.env.CLOUDANT_PASSWORD,
      database: databaseName,
      enableGzipCompression: parseCompressionEnv()
    })
  }

  // Create a document. New documents may set their `_id`, but never carry a `_rev`.
  async createDocument<T extends { _id?: string, _rev?: never }>(document: T): Promise<{ id: string, rev: string }> {
    try {
      const response = await this.client.postDocument({
        db: this.database,
        document: document
      })
      return {
        id: response.result.id!,
        rev: response.result.rev!
      }
    }
    catch (error) {
      console.error('Error creating document:', error)
      throw error
    }
  }

  // Get a document by ID
  async getDocument<T extends CloudantV1.Document>(id: string): Promise<T | null> {
    try {
      const response = await this.client.getDocument({
        db: this.database,
        docId: id
      })
      return response.result as T
    }
    catch (error: unknown) {
      const err = error as { code?: number, message?: string }
      if (err.code === 404) {
        return null
      }
      console.error('Error getting document:', error)
      throw error
    }
  }

  // Update a document
  async updateDocument<T extends CloudantV1.Document>(id: string, document: T, rev: string): Promise<{ id: string, rev: string }> {
    try {
      const response = await this.client.putDocument({
        db: this.database,
        docId: id,
        document: { ...document, _rev: rev }
      })
      return {
        id: response.result.id!,
        rev: response.result.rev!
      }
    }
    catch (error) {
      console.error('Error updating document:', error)
      throw error
    }
  }

  // Delete a document
  async deleteDocument(id: string, rev: string): Promise<void> {
    try {
      await this.client.deleteDocument({
        db: this.database,
        docId: id,
        rev: rev
      })
    }
    catch (error) {
      console.error('Error deleting document:', error)
      throw error
    }
  }

  // Query documents using Mango queries
  async queryDocuments<T extends CloudantV1.Document>(selector: Record<string, unknown>, fields?: string[]): Promise<T[]> {
    try {
      const response = await this.client.postFind({
        db: this.database,
        selector,
        fields
      })
      return response.result.docs as T[]
    }
    catch (error) {
      console.error('Error querying documents:', error)
      throw error
    }
  }

  /**
   * Query documents with pagination (limit + bookmark).
   * Use this for large datasets instead of queryDocuments to avoid loading all results.
   * Cloudant Find default limit is 25, max 200 per request.
   */
  async queryDocumentsPaginated<T extends CloudantV1.Document>(
    selector: Record<string, unknown>,
    options?: { limit?: number, bookmark?: string, fields?: string[] }
  ): Promise<{ docs: T[], bookmark?: string }> {
    try {
      const limit = Math.min(options?.limit ?? 200, 200)
      const response = await this.client.postFind({
        db: this.database,
        selector,
        limit,
        bookmark: options?.bookmark,
        fields: options?.fields
      })
      const result = response.result
      return {
        docs: result.docs as T[],
        bookmark: result.bookmark ?? undefined
      }
    }
    catch (error) {
      console.error('Error querying documents (paginated):', error)
      throw error
    }
  }

  /**
   * Get database information. Returns null if the database does not exist (404).
   * Useful for optional external databases (e.g. projects) that may not be present.
   */
  async getDatabaseInformation(): Promise<CloudantV1.DatabaseInformation | null> {
    try {
      const response = await this.client.getDatabaseInformation({
        db: this.database
      })
      return response.result
    }
    catch (error: unknown) {
      const err = error as { code?: number }
      if (err.code === 404) {
        return null
      }
      console.error('Error getting database information:', error)
      throw error
    }
  }

  // Get all documents
  async getAllDocuments<T extends CloudantV1.Document>(): Promise<T[]> {
    try {
      const response = await this.client.postAllDocs({
        db: this.database,
        includeDocs: true
      })
      return response.result.rows.map(row => row.doc as T)
    }
    catch (error) {
      console.error('Error getting all documents:', error)
      throw error
    }
  }

  /**
   * Read the database _changes feed from a given sequence.
   *
   * Used by the search indexer to pull incremental mutations (including deletions and the full
   * document body) since the last processed update sequence, so the Meilisearch indexes can be
   * kept in sync without re-reading the whole database. `since` of `'0'` returns the full feed.
   */
  async getChanges<T extends CloudantV1.Document>(options?: {
    since?: string
    limit?: number
    includeDocs?: boolean
  }): Promise<{
    lastSeq: string
    pending: number
    results: Array<{ id: string, seq?: string, deleted: boolean, doc: T | null }>
  }> {
    const response = await this.client.postChanges({
      db: this.database,
      since: options?.since ?? '0',
      limit: options?.limit,
      includeDocs: options?.includeDocs ?? true
    })

    const result = response.result
    return {
      lastSeq: (result.lastSeq as string | undefined) ?? '0',
      pending: result.pending ?? 0,
      results: result.results.map(row => ({
        id: row.id as string,
        seq: row.seq as string | undefined,
        deleted: row.deleted === true,
        doc: (row.doc as T | undefined) ?? null
      }))
    }
  }

  /**
   * Get multiple documents by ID using one request.
   * Returns documents in the same order as the input IDs, with null for missing docs.
   */
  async getDocumentsByIds<T extends CloudantV1.Document>(ids: string[]): Promise<(T | null)[]> {
    try {
      if (ids.length === 0) {
        return []
      }

      const response = await this.client.postAllDocs({
        db: this.database,
        keys: ids,
        includeDocs: true
      })

      const rowsById = new Map<string, T | null>()
      for (const row of response.result.rows) {
        const rowId = row.id || String(row.key)
        if ('error' in row && row.error === 'not_found') {
          rowsById.set(rowId, null)
          continue
        }
        rowsById.set(rowId, row.doc as T)
      }

      return ids.map(id => rowsById.get(id) ?? null)
    }
    catch (error) {
      console.error('Error getting documents by IDs:', error)
      throw error
    }
  }

  /**
   * Update multiple documents in a single bulk operation.
   * Returns normalized per-document result metadata.
   */
  async bulkUpdateDocuments<T extends CloudantV1.Document>(
    docs: T[]
  ): Promise<Array<{ id: string, rev: string, ok?: boolean, error?: string }>> {
    try {
      if (docs.length === 0) {
        return []
      }

      const response = await this.client.postBulkDocs({
        db: this.database,
        bulkDocs: {
          docs
        }
      })

      return response.result.map(result => ({
        id: result.id!,
        rev: result.rev ?? '',
        ok: result.ok,
        error: result.error
      }))
    }
    catch (error) {
      console.error('Error bulk updating documents:', error)
      throw error
    }
  }

  // Create database if it doesn't exist
  async ensureDatabase(): Promise<void> {
    try {
      const response = await this.client.putDatabase({
        db: this.database
      })
      if (response.result.ok) {
        console.log(`"${this.database}" database created.`)
      }
    }
    catch (error: unknown) {
      const err = error as { code?: number, message?: string }
      if (err.code === 412) {
        console.log(`Cannot create "${this.database}" database, it already exists.`)
      }
      else {
        console.error('Error creating database:', error)
        throw error
      }
    }
  }

  /**
   * Get a design document by its full ID (e.g. '_design/firn-inventory').
   * The Cloudant SDK rejects _design/ prefixed IDs in getDocument(),
   * so this method strips the prefix and uses the dedicated API.
   */
  async getDesignDocument<T extends CloudantV1.DesignDocument>(designDocId: string): Promise<T | null> {
    const ddocName = designDocId.replace(/^_design\//, '')
    try {
      const response = await this.client.getDesignDocument({
        db: this.database,
        ddoc: ddocName
      })
      return response.result as T
    }
    catch (error: unknown) {
      const err = error as { code?: number, status?: number, message?: string }
      if (err.code === 404 || err.status === 404) {
        return null
      }
      console.error('Error getting design document:', error)
      throw error
    }
  }

  /**
   * List all design documents in the database, including their full content.
   * Generic: returns whatever design docs exist (does not assume any name).
   * Returns an empty array if the database does not exist (404).
   * Useful for caching the views of an external, read-only database.
   */
  async listDesignDocuments<T extends CloudantV1.DesignDocument>(): Promise<T[]> {
    try {
      const response = await this.client.postDesignDocs({
        db: this.database,
        includeDocs: true
      })
      return response.result.rows
        .map(row => row.doc as T | undefined)
        .filter((doc): doc is T => doc != null)
    }
    catch (error: unknown) {
      const err = error as { code?: number, status?: number }
      if (err.code === 404 || err.status === 404) {
        return []
      }
      console.error('Error listing design documents:', error)
      throw error
    }
  }

  /**
   * Create or update a design document.
   * Uses the dedicated Cloudant SDK method that handles _design/ IDs correctly.
   */
  async putDesignDocument(designDocId: string, document: CloudantV1.DesignDocument): Promise<{ id: string, rev: string }> {
    const ddocName = designDocId.replace(/^_design\//, '')
    try {
      const response = await this.client.putDesignDocument({
        db: this.database,
        ddoc: ddocName,
        designDocument: { ...document, _id: designDocId }
      })
      return {
        id: response.result.id!,
        rev: response.result.rev!
      }
    }
    catch (error) {
      console.error('Error putting design document:', error)
      throw error
    }
  }

  /**
   * Query a CouchDB/Cloudant view.
   * Returns rows with id, key, value, and optionally doc. Compatible with CouchViewResponse<TRow>.
   */
  async queryView<TKey = unknown, TValue = unknown, TDoc extends CloudantV1.Document = CloudantV1.Document>(
    designDoc: string,
    viewName: string,
    options?: {
      key?: TKey
      keys?: TKey[]
      startkey?: TKey
      endkey?: TKey
      limit?: number
      skip?: number
      include_docs?: boolean
      descending?: boolean
      group?: boolean
      reduce?: boolean
    }
  ): Promise<{ total_rows?: number, offset?: number, rows: Array<{ id?: string, key: TKey, value: TValue, doc?: TDoc }> }> {
    try {
      const response = await this.client.postView({
        db: this.database,
        ddoc: designDoc,
        view: viewName,
        key: options?.key,
        keys: options?.keys as unknown[],
        startKey: options?.startkey,
        endKey: options?.endkey,
        limit: options?.limit,
        skip: options?.skip,
        includeDocs: options?.include_docs,
        descending: options?.descending,
        group: options?.group,
        reduce: options?.reduce
      })
      const result = response.result as { total_rows?: number, totalRows?: number, update_seq?: string, rows: Array<{ id?: string, key: TKey, value: TValue, doc?: TDoc }> }
      const totalRows = result.total_rows ?? (result as { totalRows?: number }).totalRows
      const rows = (result.rows || []).map((row: { id?: string, key: TKey, value: TValue, doc?: TDoc }) => ({
        id: row.id,
        key: row.key,
        value: row.value,
        doc: row.doc
      }))
      return {
        total_rows: totalRows,
        offset: options?.skip,
        rows
      }
    }
    catch (error) {
      console.error('Error querying view:', error)
      throw error
    }
  }

  // Test database connectivity (5 s timeout to fail fast on startup)
  async testConnection(): Promise<boolean> {
    const CONNECTION_TIMEOUT_MS = 2000
    try {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('connection timeout')), CONNECTION_TIMEOUT_MS)
      )
      await Promise.race([
        this.client.getDatabaseInformation({ db: this.database }),
        timeout
      ])
      return true
    }
    catch (error: unknown) {
      const err = error as { code?: number | string, message?: string }
      // Check for specific connection errors
      if (this.isConnectionError(err)) {
        console.error('❌ Database connection failed:', err.message)
        console.error('   This indicates the database server is not available.')
        console.error('   Please ensure CouchDB is running and accessible.')
        return false
      }

      // If it's a 404, the database doesn't exist but the server is reachable
      if (err.code === 404) {
        console.log(`Database "${this.database}" does not exist, but server is reachable.`)
        return true
      }

      // For other errors, log but don't treat as connection failure
      console.error('Database test failed with error:', err.message)
      return false
    }
  }

  // Check if an error is a connection error
  private isConnectionError(error: { code?: number | string, message?: string }): boolean {
    const errorMessage = error.message?.toLowerCase() || ''
    const errorCode = error.code?.toString().toLowerCase() || ''

    // Common connection error patterns
    const connectionErrorPatterns = [
      'econnrefused',
      'connection refused',
      'connect econnrefused',
      'network error',
      'timeout',
      'enotfound',
      'getaddrinfo enotfound',
      'unable to connect',
      'connection failed',
      'connection timeout'
    ]

    return connectionErrorPatterns.some(pattern =>
      errorMessage.includes(pattern) || errorCode.includes(pattern)
    )
  }

  // Validate database connection and terminate if not available
  async validateConnection(): Promise<void> {
    console.log('🛋  Validating database connection...')

    const isConnected = await this.testConnection()

    if (!isConnected) {
      console.error('❌ Database connection validation failed!')
      console.error('   The application cannot start without a database connection.')
      console.error('   Please check your database configuration and ensure CouchDB is running.')
      console.error('   Environment variables:')
      console.error(`   - CLOUDANT_URL: ${process.env.CLOUDANT_URL || '- (not set)'}`)
      console.error(`   - CLOUDANT_USERNAME: ${process.env.CLOUDANT_USERNAME ? '****** (set)' : '- (not set)'}`)
      console.error(`   - CLOUDANT_PASSWORD: ${process.env.CLOUDANT_PASSWORD ? '****** (set)' : '- (not set)'}`)
      console.error(`   - CLOUDANT_DATABASE: ${process.env.CLOUDANT_DATABASE || 'firn (default)'}`)
    }
    else {
      console.log('✅ Database connection validated successfully')
    }
  }
}

// Export a singleton instance with default configuration
export const couchDB = new CouchDBConnector()

// Helper function to ensure database exists
export async function ensureDatabase() {
  await couchDB.ensureDatabase()
}

// Helper function to validate database connection
export async function validateDatabaseConnection() {
  await couchDB.validateConnection()
}

// Helper function to load and validate a design-document JSON file from server/database/couchdb-views.
export async function loadDesignDoc(pathParts: string[], fallbackId: string): Promise<ViewsDocument | null> {
  try {
    const filePath = join(process.cwd(), ...pathParts)
    const raw = await readFile(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<ViewsDocument>

    if (!parsed || typeof parsed !== 'object' || !parsed.views || typeof parsed.views !== 'object') {
      throw new Error(`Invalid CouchDB view definition at ${filePath}`)
    }

    return {
      ...(parsed as ViewsDocument),
      _id: parsed._id ?? fallbackId,
      language: parsed.language ?? 'javascript'
    }
  }
  catch (error: unknown) {
    const err = error as { code?: string, message?: string }
    if (err.code === 'ENOENT') {
      console.warn(`Inventory view definition not found: ${pathParts.join('/')}`)
      return null
    }

    throw new Error(`Failed to load inventory view definition (${pathParts.join('/')}): ${err.message ?? 'Unknown error'}`, { cause: error })
  }
}

/* Helper function to upsert a CouchDB design document while preserving current revision control. */
export async function upsertDesignDoc(designDoc: ViewsDocument, connector: CouchDBConnector = couchDB): Promise<void> {
  const existing = await connector.getDesignDocument<ViewsDocument & CloudantV1.DesignDocument>(designDoc._id)

  if (existing && existing._rev) {
    const nextDoc = {
      ...existing,
      ...designDoc,
      _id: designDoc._id,
      _rev: existing._rev
    }

    await connector.putDesignDocument(designDoc._id, nextDoc as CloudantV1.DesignDocument)
    return
  }

  await connector.putDesignDocument(designDoc._id, designDoc as unknown as CloudantV1.DesignDocument)
}

// Export types for use in other modules
export type { BaseDocument, ViewsDocument }
