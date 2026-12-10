import type { BaseDocument } from '../server/database/couchdb'
import type { FirnProjectBookmark } from './projects-firn'
import type { FirnUserToken } from './tokens'

// =============================================================================================
// Types for authentication and authorization used in Firn
// =============================================================================================

/*
 * Client-safe user stub for audit log entries. Replaces the stored
 * TypedDocumentReference<FirnUser> (which holds a CouchDB _id) with an enriched,
 * display-only projection — resolved server-side, analogous to SerializedEntityRef.
 * Never exposes the CouchDB _id to the client.
 */
export interface SerializedUserRef {
  /* Stable public user identifier (never the CouchDB _id). */
  firnId: string
  /* Display name (Google name, or given + family name). */
  name: string
  /* Avatar image URL, or null when unavailable (client falls back to initials). */
  avatar: string | null
}

// Full user object as it is stored in the database
export interface FirnUser extends BaseDocument {
  type: 'firnUser'
  schema: 1
  firnId: string
  googleId: number
  googleName: string
  googleGivenName: string
  googleFamilyName: string
  googleAvatar: string | null
  googleEmail: string
  googleEmailVerified: boolean
  // GitHub-specific fields for linking
  githubId: number | null
  githubNodeId: string | null
  githubName: string | null
  githubAvatar: string | null
  githubEmail: string | null
  githubUrl: string | null
  // Timestamps
  createdAt: string
  lastSeenAt: string
  // User properties
  allowLogin: boolean
  isRetired: boolean
  isAdmin: boolean
  // User-related collections
  permissions: string[]
  preferences: string[]
  projectBookmarks: FirnProjectBookmark[]
  tokens: FirnUserToken[]
}

// Firn user query object, used for matching a user by firnId
export interface FirnUserQuery extends Partial<FirnUser> {
  firnId: string
}

// Google OAuth user object
export interface GoogleUser extends Partial<FirnUser> {
  provider: 'google'
  googleId: number
  googleName: string
  googleGivenName: string
  googleFamilyName: string
  googleAvatar: string
  googleEmail: string
  googleEmailVerified: boolean
}

// Google user query object, used for matching a user by Google ID and e-mail
export interface GoogleUserQuery extends Partial<FirnUser> {
  provider: 'google'
  googleId: number
  googleEmail: string
}

// GitHub OAuth user object
export interface GitHubUser extends Partial<FirnUser> {
  provider: 'github'
  githubId: number
  githubNodeId: string | null
  githubName: string | null
  githubAvatar: string | null
  githubEmail: string | null
  githubUrl: string
}

// User object as it is stored in the session cookie, no sensitive data
export interface SessionUser {
  provider: 'github' | 'google' | 'token'
  name: string
  givenName?: string
  familyName?: string
  avatar: string | null
  linkedGitHub: boolean
  // Purely informational fields for UI rendering, not to be used for authentication!
  isAdminClientside: boolean
}

// Private user object, only available on server side
export interface SessionUserSecure {
  id: string
  rev?: string
  allowLogin: boolean
  isRetired: boolean
  isAdmin: boolean
  permissions: string[]
}

// Display user object, used for displaying user information about other users to an admin
export interface DisplayUserToAdmin {
  firnId: string
  googleId?: number
  googleName?: string
  googleGivenName?: string
  googleFamilyName?: string
  googleAvatar: string | null
  googleEmail: string
  githubId: number | null
  githubAvatar: string | null
  githubUrl: string | null
  createdAt?: string
  lastSeenAt?: string
  allowLogin: boolean
  isRetired: boolean
  isAdmin: boolean
  permissions: string[]
  tokens: FirnUserToken[]
}

// Display user object, used for displaying user information about other users to regular Firn users
export interface DisplayUserToUsers {
  firnId: string
  googleName?: string
  googleGivenName?: string
  googleFamilyName?: string
  googleAvatar: string | null
  googleEmail: string
  githubAvatar: string | null
}

// Auth status object to render toast notifications in the UI, amended to the UserSession interface
export interface AuthStatus {
  kind: 'base' | 'success' | 'warning' | 'error'
  reject: boolean
  title: string
  message: string
}

/*
 * Someone who has just registered and awaits approval. They are not logged in: their session has
 * no `user`. It only lets the registration finish, i.e. optionally link GitHub.
 */
export interface PendingRegistration {
  name: string
  avatar: string | null
  /* Epoch milliseconds. It expires quickly, because computers are shared. */
  startedAt: number
}

// Extend the auth-utils module type declarations to include our custom fields
declare module '#auth-utils' {

  // Exporting it as 'type User = SessionUser' makes eslint happy, but it broke type checking on many components.
  // eslint-disable-next-line
  interface User extends SessionUser {}
  // eslint-disable-next-line
  interface SecureSessionData extends SessionUserSecure {}
  interface UserSession extends UserSession {
    authStatus?: AuthStatus
    registration?: PendingRegistration
  }
}
