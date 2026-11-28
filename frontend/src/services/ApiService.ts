/**
 * API Service Layer
 * Handles all communication with the backend API
 * This layer can be reused by Android and iOS clients
 */

import { OutfitResponse, ApiError, OutfitHistoryEntry } from '../models/OutfitModels';
import { GuestUsage, GuestLimitReachedError } from '../models/GuestModels';
import {
  RegisterRequest,
  LoginRequest,
  OAuthLoginRequest,
  TokenResponse,
  User,
} from '../models/AuthModels';
import {
  WardrobeItem,
  WardrobeItemCreate,
  WardrobeItemUpdate,
  WardrobeSummary,
  WardrobeGapAnalysisRequest,
  WardrobeGapAnalysisResponse,
  WardrobeFitEvaluateRequest,
  WardrobeFitEvaluateResponse,
} from '../models/WardrobeModels';
import {
  WeekPlan,
  WeekPlanGenerateRequest,
  WeekPlanHistoryListResponse,
  WeekPlanPresetCreateRequest,
  WeekPlanPresetItem,
  WeekPlanPresetLimitPatchRequest,
  WeekPlanPresetLimitPatchResponse,
  WeekPlanPresetListResponse,
  WeekPlanPresetUpdateRequest,
  WeekPlanToday,
  WeekPlanUpsertRequest,
} from '../models/WeekPlanModels';
import { CapabilitiesResponse } from '../models/CapabilityModels';
import { getGuestSessionId } from '../utils/guestSession';
import { reportClientError, setClientErrorReporter } from '../utils/reportClientError';

export const OUTFIT_HISTORY_PAGE_SIZE = 20;
/** Backend clamps larger values; never request more. */
export const OUTFIT_HISTORY_MAX_LIMIT = 100;

export interface OutfitHistoryQuery {
  limit?: number;
  offset?: number;
  /** Server-side Past Suggestions filter (source item, any slot id, or identical legacy photo). */
  wardrobeItemId?: number | null;
  /** false → text-only entries (no thumbnails / model images); used for the random-pick pool. */
  includeImages?: boolean;
}

class ApiService {
  private baseUrl: string;
  private authToken: string | null = null;

  constructor() {
    this.baseUrl = process.env.REACT_APP_API_URL || 'http://localhost:8001';
    // Load token from localStorage on initialization
    this.authToken = localStorage.getItem('auth_token');
    setClientErrorReporter(async (payload) => {
      await this.reportClientErrorEvent(payload);
    });
  }

  /**
   * Set authentication token
   * @param token - JWT token
   */
  setAuthToken(token: string | null): void {
    this.authToken = token;
    if (token) {
      localStorage.setItem('auth_token', token);
    } else {
      localStorage.removeItem('auth_token');
    }
  }

  /**
   * Get authentication token
   * @returns Current auth token or null
   */
  getAuthToken(): string | null {
    return this.authToken || localStorage.getItem('auth_token');
  }

  /**
   * Get headers with authentication if token exists
   * @param includeAuth - Whether to include authentication header
   * @param isFormData - Whether this is a FormData request (don't set Content-Type)
   * @returns Headers object
   */
  private getHeaders(includeAuth: boolean = true, isFormData: boolean = false): HeadersInit {
    const headers: HeadersInit = {};
    
    if (includeAuth && this.getAuthToken()) {
      headers['Authorization'] = `Bearer ${this.getAuthToken()}`;
    } else if (!this.getAuthToken()) {
      headers['X-Guest-Session-Id'] = getGuestSessionId();
    }
    
    // Don't set Content-Type for FormData - browser sets it automatically with boundary
    if (!isFormData && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    
    return headers;
  }

  /**
   * Log API request to console
   * @param method - HTTP method
   * @param url - Request URL
   * @param data - Request data (optional)
   */
  private logRequest(method: string, url: string, data?: any): void {
    console.log(`[API Request] ${method} ${url}`);
    if (data) {
      // Don't log FormData or large objects
      if (data instanceof FormData) {
        console.log(`[API Request] FormData with ${Array.from(data.keys()).length} fields`);
        // Log FormData entries (excluding files)
        Array.from(data.entries()).forEach(([key, value]) => {
          if (value instanceof File) {
            console.log(`[API Request]   ${key}: File (${value.name}, ${value.size} bytes)`);
          } else {
            console.log(`[API Request]   ${key}: ${value}`);
          }
        });
      } else if (typeof data === 'string') {
        console.log(`[API Request] Body: ${data.substring(0, 200)}${data.length > 200 ? '...' : ''}`);
      } else {
        console.log(`[API Request] Body:`, data);
      }
    }
  }

  /**
   * Log API response to console
   * @param method - HTTP method
   * @param url - Request URL
   * @param status - Response status
   * @param data - Response data (optional)
   */
  private logResponse(method: string, url: string, status: number, data?: any): void {
    const statusColor = status >= 200 && status < 300 ? 'green' : status >= 400 ? 'red' : 'orange';
    console.log(`%c[API Response] ${method} ${url} - ${status}`, `color: ${statusColor}`);
    if (data) {
      // Truncate large responses
      const dataStr = typeof data === 'string' ? data : JSON.stringify(data);
      if (dataStr.length > 500) {
        console.log(`[API Response] Data: ${dataStr.substring(0, 500)}... (truncated)`);
      } else {
        console.log(`[API Response] Data:`, data);
      }
    }
  }

  /**
   * Wrapper for fetch with automatic logging
   * @param url - Request URL
   * @param options - Fetch options
   * @returns Promise with response
   */
  private async fetchWithLogging(url: string, options: RequestInit = {}): Promise<Response> {
    const method = options.method || 'GET';
    this.logRequest(method, url, options.body);

    let response: Response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Network error';
      if (!url.includes('/api/error-events')) {
        void reportClientError({
          error_code: 'network_error',
          message,
          endpoint: url.replace(this.baseUrl, ''),
          method,
        });
      }
      throw error;
    }

    // Clone response to read body without consuming it
    const clonedResponse = response.clone();
    let responseData: any = null;

    try {
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        responseData = await clonedResponse.json();
      } else if (contentType && contentType.includes('text/')) {
        responseData = await clonedResponse.text();
      }
    } catch (e) {
      // Ignore parsing errors
    }

    this.logResponse(method, url, response.status, responseData);

    if (!response.ok && !url.includes('/api/error-events') && response.status >= 400) {
      const codeFromBody =
        responseData && typeof responseData === 'object' && typeof responseData.code === 'string'
          ? responseData.code
          : null;
      const detail =
        responseData && typeof responseData === 'object'
          ? responseData.detail || responseData.message
          : null;
      void reportClientError({
        error_code: codeFromBody || `http_${response.status}`,
        message:
          typeof detail === 'string'
            ? detail
            : `HTTP ${response.status}: ${response.statusText || 'request failed'}`,
        status_code: response.status,
        endpoint: url.replace(this.baseUrl, ''),
        method,
        context: codeFromBody ? { code: codeFromBody } : undefined,
      });
    }

    return response;
  }

  /**
   * Get outfit suggestion from backend API
   * @param image - Image file to analyze
   * @param textInput - Additional context or preferences
   * @param generateModelImage - Whether to generate AI model image
   * @param location - User's location for model customization
   * @param imageModel - Image generation model
   * @param useWardrobeOnly - If true, only suggest items from user's wardrobe (requires auth)
   * @param previousOutfitText - When set, AI should propose a different outfit than this description
   * @returns Promise with outfit suggestion
   */
  async getSuggestion(
    image: File,
    textInput: string = '',
    generateModelImage: boolean = false,
    location: string | null = null,
    imageModel: string = 'dalle3',
    useWardrobeOnly: boolean = false,
    sourceWardrobeItemId: number | null = null,
    previousOutfitText: string | null = null,
    occasion?: string,
    season?: string,
    style?: string,
    signal?: AbortSignal
  ): Promise<OutfitResponse> {
    try {
      const formData = new FormData();
      formData.append('image', image);
      formData.append('text_input', textInput);
      formData.append('generate_model_image', generateModelImage.toString());
      formData.append('image_model', imageModel);
      formData.append('use_wardrobe_only', useWardrobeOnly.toString());
      if (occasion) formData.append('occasion', occasion);
      if (season) formData.append('season', season);
      if (style) formData.append('style', style);
      if (sourceWardrobeItemId !== null) {
        formData.append('source_wardrobe_item_id', sourceWardrobeItemId.toString());
      }
      if (previousOutfitText !== null && previousOutfitText.length > 0) {
        formData.append('previous_outfit_text', previousOutfitText);
      }
      console.log('FormData - generate_model_image:', generateModelImage.toString());
      console.log('FormData - image_model:', imageModel);
      if (location) {
        formData.append('location', location);
        console.log('FormData - location:', location);
      } else {
        console.log('FormData - location: not provided');
      }

      const url = `${this.baseUrl}/api/suggest-outfit`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
        signal,
      });

      const responseData = await response.json().catch(() => null);

      if (!response.ok) {
        if (responseData) {
          const error: ApiError = responseData;
          if (response.status === 403 && error.code === 'guest_limit_reached') {
            throw new GuestLimitReachedError(
              error.detail ||
                "You've used your 3 free AI outfit suggestions. Create an account to keep using the app."
            );
          }
          throw new Error(error.detail || 'Failed to get outfit suggestion');
        }
        throw new Error(`Server error: ${response.status} ${response.statusText}`);
      }

      return responseData as OutfitResponse;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('An unexpected error occurred');
    }
  }

  /**
   * Get wardrobe-only outfit suggestion (no uploaded image)
   * Uses occasion, season, style, and optional free-text preferences
   */
  async getWardrobeOnlySuggestion(
    occasion: string,
    season: string,
    style: string,
    textInput: string = '',
    signal?: AbortSignal,
    selectedWardrobeItemIds?: number[],
    previousOutfitText?: string,
    avoidOutfitTexts?: string[]
  ): Promise<OutfitResponse> {
    try {
      const url = `${this.baseUrl}/api/suggest-outfit-from-wardrobe`;
      const body: {
        occasion: string;
        season: string;
        style: string;
        text_input: string;
        selected_wardrobe_item_ids?: number[];
        previous_outfit_text?: string;
        avoid_outfit_texts?: string[];
      } = {
        occasion,
        season,
        style,
        text_input: textInput,
      };
      if (selectedWardrobeItemIds && selectedWardrobeItemIds.length > 0) {
        body.selected_wardrobe_item_ids = selectedWardrobeItemIds;
      }
      const prev = previousOutfitText?.trim();
      if (prev) {
        body.previous_outfit_text = prev;
      }
      if (avoidOutfitTexts && avoidOutfitTexts.length > 0) {
        body.avoid_outfit_texts = avoidOutfitTexts;
      }

      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, false), // include auth token for wardrobe-only endpoint
        body: JSON.stringify(body),
        signal,
      });

      const responseData = await response.json().catch(() => null);

      if (!response.ok) {
        let errorMessage = 'Failed to get wardrobe-only suggestion';
        if (responseData) {
          const error: ApiError = responseData;
          errorMessage = error.detail || errorMessage;
        } else {
          errorMessage = `Server error: ${response.status} ${response.statusText}`;
        }
        throw new Error(errorMessage);
      }

      return responseData as OutfitResponse;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('An unexpected error occurred');
    }
  }

  /**
   * Get guest AI usage for the current device session.
   */
  async getGuestUsage(): Promise<GuestUsage> {
    try {
      const url = `${this.baseUrl}/api/guest-usage`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(false),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get guest usage');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get guest usage');
    }
  }

  /**
   * Health check endpoint
   * @returns Promise with health status
   */
  async healthCheck(): Promise<{ status: string; version: string }> {
    try {
      const url = `${this.baseUrl}/health`;
      const response = await this.fetchWithLogging(url);
      
      if (!response.ok) {
        throw new Error('Health check failed');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Health check failed');
    }
  }

  /**
   * Set custom base URL (useful for testing or different environments)
   * @param url - New base URL
   */
  setBaseUrl(url: string): void {
    this.baseUrl = url;
  }

  /**
   * Get current base URL
   * @returns Current base URL
   */
  getBaseUrl(): string {
    return this.baseUrl;
  }

  /**
   * Get one page of outfit history (newest first). A page shorter than `limit` is the last page.
   * List entries carry `image_thumbnail` only (`image_data` is null); use getOutfitHistoryEntry for the full photo.
   */
  async getOutfitHistory(options: OutfitHistoryQuery = {}): Promise<OutfitHistoryEntry[]> {
    try {
      const limit = Math.min(Math.max(1, Math.floor(options.limit ?? OUTFIT_HISTORY_PAGE_SIZE)), OUTFIT_HISTORY_MAX_LIMIT);
      const params = new URLSearchParams();
      params.append('limit', String(limit));
      params.append('offset', String(Math.max(0, Math.floor(options.offset ?? 0))));
      if (options.wardrobeItemId != null) {
        params.append('wardrobe_item_id', String(options.wardrobeItemId));
      }
      if (options.includeImages === false) {
        params.append('include_images', 'false');
      }
      const url = `${this.baseUrl}/api/outfit-history?${params.toString()}`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get outfit history');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to fetch outfit history');
    }
  }

  /**
   * Get a single history entry with the full input photo in `image_data`.
   */
  async getOutfitHistoryEntry(entryId: number): Promise<OutfitHistoryEntry> {
    try {
      const url = `${this.baseUrl}/api/outfit-history/${entryId}`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json().catch(() => ({ detail: '' }));
        throw new Error(error.detail || 'Failed to get outfit history entry');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get outfit history entry');
    }
  }

  /**
   * Get outfit suggestion from a wardrobe item
   * @param wardrobeItemId - ID of the wardrobe item to use
   * @param textInput - Additional context or preferences
   * @param generateModelImage - Whether to generate AI model image
   * @param location - User's location for model customization
   * @param imageModel - Image generation model (dalle3, stable-diffusion, nano-banana)
   * @returns Promise with outfit suggestion
   */
  async getSuggestionFromWardrobeItem(
    wardrobeItemId: number,
    textInput: string = '',
    generateModelImage: boolean = false,
    location: string | null = null,
    imageModel: string = 'dalle3',
    useWardrobeOnly: boolean = false,
    occasion?: string,
    season?: string,
    style?: string
  ): Promise<OutfitResponse> {
    try {
      const formData = new FormData();
      formData.append('text_input', textInput);
      formData.append('generate_model_image', generateModelImage.toString());
      formData.append('image_model', imageModel);
      formData.append('use_wardrobe_only', useWardrobeOnly.toString());
      if (occasion) formData.append('occasion', occasion);
      if (season) formData.append('season', season);
      if (style) formData.append('style', style);
      if (location) {
        formData.append('location', location);
      }

      const url = `${this.baseUrl}/api/suggest-outfit-from-wardrobe-item/${wardrobeItemId}`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
      });

      if (!response.ok) {
        let errorMessage = 'Failed to get outfit suggestion';
        try {
          const error: ApiError = await response.json();
          errorMessage = error.detail || errorMessage;
        } catch (parseError) {
          errorMessage = `Server error: ${response.status} ${response.statusText}`;
        }
        throw new Error(errorMessage);
      }

      const data: OutfitResponse = await response.json();
      
      console.log('API Response received (wardrobe item):', {
        hasModelImage: !!data.model_image,
        modelImageLength: data.model_image?.length || 0,
      });
      
      return data;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('An unexpected error occurred');
    }
  }

  /**
   * Delete an outfit history entry
   * @param entryId - History entry ID to delete
   * @returns Promise with success message
   */
  async deleteOutfitHistory(entryId: number): Promise<void> {
    try {
      const url = `${this.baseUrl}/api/outfit-history/${entryId}`;
      const response = await this.fetchWithLogging(url, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to delete history entry');
      }

      // No response body expected for successful delete
      return;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to delete outfit history entry');
    }
  }

  /**
   * Check if an uploaded image is a duplicate
   * @param image - Image file to check
   * @returns Promise with duplicate check result
   */
  async checkDuplicate(
    image: File,
    signal?: AbortSignal
  ): Promise<{ is_duplicate: boolean; existing_suggestion?: OutfitResponse }> {
    try {
      const formData = new FormData();
      formData.append('image', image);

      const url = `${this.baseUrl}/api/check-duplicate`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
        signal,
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to check duplicate');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to check duplicate');
    }
  }

  /**
   * Register a new user and automatically log them in
   * @param registerData - User registration data
   * @returns Promise with access token and user information (auto-login)
   */
  async register(registerData: RegisterRequest): Promise<TokenResponse> {
    try {
      const url = `${this.baseUrl}/api/auth/register`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(registerData),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Registration failed');
      }

      const data: TokenResponse = await response.json();
      
      // Auto-login: Set token from registration response
      if (data.access_token) {
        this.setAuthToken(data.access_token);
      }
      
      return data;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Registration failed');
    }
  }

  /**
   * Activate user account with activation token
   * @param token - Activation token from email
   * @returns Promise with activation success message
   */
  async activateAccount(token: string): Promise<{ message: string }> {
    try {
      const url = `${this.baseUrl}/api/auth/activate/${token}`;
      const response = await this.fetchWithLogging(url, {
        method: 'GET',
        headers: this.getHeaders(false),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Activation failed');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Activation failed');
    }
  }

  /**
   * Login and get access token
   * @param loginData - Login credentials
   * @returns Promise with token and user information
   */
  async login(loginData: LoginRequest): Promise<TokenResponse> {
    try {
      const formData = new URLSearchParams();
      formData.append('username', loginData.username);
      formData.append('password', loginData.password);

      const url = `${this.baseUrl}/api/auth/login`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formData.toString(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Login failed');
      }

      const data: TokenResponse = await response.json();
      // Store token
      this.setAuthToken(data.access_token);
      return data;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Login failed');
    }
  }

  /**
   * Sign in with Google or Apple id_token
   * @param oauthData - Provider and provider JWT
   * @returns Promise with token and user information
   */
  async oauthLogin(oauthData: OAuthLoginRequest): Promise<TokenResponse> {
    try {
      const url = `${this.baseUrl}/api/auth/oauth`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(oauthData),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'OAuth sign-in failed');
      }

      const data: TokenResponse = await response.json();
      this.setAuthToken(data.access_token);
      return data;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('OAuth sign-in failed');
    }
  }

  /**
   * Change user password
   * @param currentPassword - Current password
   * @param newPassword - New password
   * @returns Promise with success message
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    try {
      const url = `${this.baseUrl}/api/auth/change-password`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to change password');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to change password');
    }
  }

  /**
   * Get current authenticated user
   * @returns Promise with current user information
   */
  async getCurrentUser(): Promise<User> {
    try {
      const url = `${this.baseUrl}/api/auth/me`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        if (response.status === 401) {
          // Token expired or invalid
          this.setAuthToken(null);
          throw new Error('Session expired. Please login again.');
        }
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get user information');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get user information');
    }
  }

  /**
   * Logout current user
   */
  logout(): void {
    this.setAuthToken(null);
  }

  /**
   * Check if a wardrobe image is a duplicate
   * @param image - Image file to check
   * @returns Promise with duplicate check result
   */
  async checkWardrobeDuplicate(
    image: File
  ): Promise<{ is_duplicate: boolean; existing_item?: WardrobeItem }> {
    try {
      const formData = new FormData();
      formData.append('image', image);

      const url = `${this.baseUrl}/api/wardrobe/check-duplicate`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
      });

      if (!response.ok) {
        let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
        try {
          const error: ApiError = await response.json();
          errorMessage = error.detail || errorMessage;
        } catch (e) {
          // If JSON parsing fails, use status text
        }
        throw new Error(errorMessage);
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to check duplicate');
    }
  }

  /**
   * Add a new item to user's wardrobe
   * @param itemData - Wardrobe item data
   * @param image - Optional image file
   * @returns Promise with created wardrobe item
   */
  async addWardrobeItem(
    itemData: WardrobeItemCreate,
    image?: File
  ): Promise<WardrobeItem> {
    try {
      const formData = new FormData();
      formData.append('category', itemData.category);
      formData.append('color', itemData.color);
      formData.append('description', itemData.description);
      if (image) formData.append('image', image);

      const url = `${this.baseUrl}/api/wardrobe`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to add wardrobe item');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to add wardrobe item');
    }
  }

  /**
   * Get user's wardrobe items with pagination and search
   * @param category - Optional category filter
   * @param search - Optional search query
   * @param limit - Optional limit for pagination (default: 10)
   * @param offset - Optional offset for pagination
   * @returns Promise with paginated wardrobe items response
   */
  async getWardrobe(
    category?: string, 
    search?: string, 
    limit?: number, 
    offset?: number
  ): Promise<{ items: WardrobeItem[]; total: number; limit: number; offset: number }> {
    try {
      const params = new URLSearchParams();
      if (category) params.append('category', category);
      if (search) params.append('search', search);
      if (limit !== undefined) params.append('limit', limit.toString());
      if (offset !== undefined) params.append('offset', offset.toString());
      
      const url = `${this.baseUrl}/api/wardrobe${params.toString() ? '?' + params.toString() : ''}`;
      
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get wardrobe');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get wardrobe');
    }
  }

  /**
   * Get wardrobe summary/statistics
   * @returns Promise with wardrobe summary
   */
  /**
   * Get a random outfit from wardrobe based on occasion, season, and style
   */
  async getRandomOutfit(
    occasion: string = 'everyday',
    season: string = 'all-season',
    style: string = 'classic'
  ): Promise<OutfitResponse> {
    try {
      const params = new URLSearchParams({ occasion, season, style });
      const url = `${this.baseUrl}/api/wardrobe/random-outfit?${params}`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });
      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get random outfit');
      }
      return await response.json();
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error('Failed to get random outfit');
    }
  }

  /**
   * Analyze wardrobe for missing colors/styles by category.
   */
  async analyzeWardrobeGaps(
    request: WardrobeGapAnalysisRequest,
    signal?: AbortSignal
  ): Promise<WardrobeGapAnalysisResponse> {
    try {
      const url = `${this.baseUrl}/api/wardrobe/analyze-gaps`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(request),
        signal,
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to analyze wardrobe gaps');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to analyze wardrobe gaps');
    }
  }

  /**
   * Evaluate how a wardrobe item (or attribute candidate) pairs with owned pieces + goal.
   */
  async evaluateWardrobeFit(
    request: WardrobeFitEvaluateRequest,
    signal?: AbortSignal
  ): Promise<WardrobeFitEvaluateResponse> {
    try {
      const url = `${this.baseUrl}/api/wardrobe/evaluate-fit`;
      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(request),
        signal,
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to evaluate wardrobe fit');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to evaluate wardrobe fit');
    }
  }

  async getWardrobeSummary(): Promise<WardrobeSummary> {
    try {
      const url = `${this.baseUrl}/api/wardrobe/summary`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get wardrobe summary');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get wardrobe summary');
    }
  }

  /**
   * Get a specific wardrobe item
   * @param itemId - Wardrobe item ID
   * @returns Promise with wardrobe item
   */
  async getWardrobeItem(itemId: number): Promise<WardrobeItem> {
    try {
      const url = `${this.baseUrl}/api/wardrobe/${itemId}`;
      const response = await this.fetchWithLogging(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to get wardrobe item');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to get wardrobe item');
    }
  }

  /**
   * Update a wardrobe item
   * @param itemId - Wardrobe item ID
   * @param itemData - Updated item data
   * @param image - Optional new image file
   * @returns Promise with updated wardrobe item
   */
  async updateWardrobeItem(
    itemId: number,
    itemData: WardrobeItemUpdate,
    image?: File
  ): Promise<WardrobeItem> {
    try {
      const formData = new FormData();
      if (itemData.category) formData.append('category', itemData.category);
      if (itemData.name !== undefined) formData.append('name', itemData.name || '');
      if (itemData.description !== undefined) formData.append('description', itemData.description || '');
      if (itemData.color !== undefined) formData.append('color', itemData.color || '');
      if (itemData.brand !== undefined) formData.append('brand', itemData.brand || '');
      if (itemData.size !== undefined) formData.append('size', itemData.size || '');
      if (itemData.tags !== undefined) formData.append('tags', itemData.tags || '');
      if (itemData.condition !== undefined) formData.append('condition', itemData.condition || '');
      if (image) formData.append('image', image);

      const url = `${this.baseUrl}/api/wardrobe/${itemId}`;
      const response = await this.fetchWithLogging(url, {
        method: 'PUT',
        headers: this.getHeaders(true, true), // isFormData = true
        body: formData,
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to update wardrobe item');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to update wardrobe item');
    }
  }

  /**
   * Analyze a wardrobe item image and extract properties using AI
   * @param image - Image file to analyze
   * @returns Promise with extracted properties
   */
  async analyzeWardrobeImage(image: File, modelType: string = 'blip'): Promise<{
    category: string;
    color: string;
    description: string;
    model_used?: string;
  }> {
    try {
      const formData = new FormData();
      formData.append('image', image);
      formData.append('model_type', modelType); // Pass model selection to backend

      const url = `${this.baseUrl}/api/wardrobe/analyze-image`;
      const headers = this.getHeaders(true, true); // isFormData = true
      
      console.log('🔍 Analyzing wardrobe image:', {
        url,
        hasToken: !!this.getAuthToken(),
        method: 'POST'
      });

      const response = await this.fetchWithLogging(url, {
        method: 'POST',
        headers: headers,
        body: formData,
      });

      if (!response.ok) {
        let errorMessage = 'Failed to analyze image';
        try {
          const error: ApiError = await response.json();
          errorMessage = error.detail || errorMessage;
          console.error('❌ API Error:', error);
        } catch (parseError) {
          errorMessage = `Server error: ${response.status} ${response.statusText}`;
          console.error('❌ Parse Error:', parseError);
        }
        throw new Error(errorMessage);
      }

      const result = await response.json();
      console.log('✅ Analysis result:', result);
      return result;
    } catch (error) {
      console.error('❌ Analyze image error:', error);
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to analyze wardrobe image');
    }
  }

  /**
   * Delete a wardrobe item
   * @param itemId - Wardrobe item ID
   * @returns Promise with success message
   */
  async deleteWardrobeItem(itemId: number): Promise<{ message: string }> {
    try {
      const url = `${this.baseUrl}/api/wardrobe/${itemId}`;
      const response = await this.fetchWithLogging(url, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const error: ApiError = await response.json();
        throw new Error(error.detail || 'Failed to delete wardrobe item');
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to delete wardrobe item');
    }
  }

  /**
   * Get access logs (admin-only)
   */
  async getAccessLogs(params: {
    country?: string;
    city?: string;
    age_group?: string;
    ip_address?: string;
    user?: string;
    user_id?: number;
    operation_type?: string;
    start_date?: string;
    end_date?: string;
    endpoint?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<any> {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '') return;
      search.append(k, String(v));
    });

    const url = `${this.baseUrl}/api/access-logs/${search.toString() ? `?${search.toString()}` : ''}`;
    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }

    return await response.json();
  }

  /**
   * Get aggregated access-log stats (admin-only)
   */
  async getAccessLogStats(
    params: { start_date?: string; end_date?: string; user?: string; user_id?: number } = {}
  ): Promise<any> {
    const search = new URLSearchParams();
    if (params.start_date) search.append('start_date', params.start_date);
    if (params.end_date) search.append('end_date', params.end_date);
    if (params.user) search.append('user', params.user);
    if (params.user_id !== undefined) search.append('user_id', String(params.user_id));
    const url = `${this.baseUrl}/api/access-logs/stats${search.toString() ? `?${search.toString()}` : ''}`;

    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * Get access-log timeline grouped by time period (admin-only)
   */
  async getAccessLogTimeline(params: {
    start_date?: string;
    end_date?: string;
    country?: string;
    city?: string;
    user?: string;
    user_id?: number;
    group_by?: 'hour' | 'day' | 'week';
  } = {}): Promise<any> {
    const search = new URLSearchParams();
    if (params.start_date) search.append('start_date', params.start_date);
    if (params.end_date) search.append('end_date', params.end_date);
    if (params.country) search.append('country', params.country);
    if (params.city) search.append('city', params.city);
    if (params.user) search.append('user', params.user);
    if (params.user_id !== undefined) search.append('user_id', String(params.user_id));
    if (params.group_by) search.append('group_by', params.group_by);
    const url = `${this.baseUrl}/api/access-logs/timeline${search.toString() ? `?${search.toString()}` : ''}`;

    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * Get outfit search report aggregates (admin-only)
   */
  async getSearchReports(params: {
    start_date?: string;
    end_date?: string;
    occasion?: string;
    season?: string;
    style?: string;
    user?: string;
    user_id?: number;
  } = {}): Promise<any> {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '') return;
      search.append(k, String(v));
    });
    const url = `${this.baseUrl}/api/reports/searches${search.toString() ? `?${search.toString()}` : ''}`;

    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * Get usage breakdown stats (admin-only)
   */
  async getAccessLogUsage(
    params: { start_date?: string; end_date?: string; user?: string; user_id?: number } = {}
  ): Promise<any> {
    const search = new URLSearchParams();
    if (params.start_date) search.append('start_date', params.start_date);
    if (params.end_date) search.append('end_date', params.end_date);
    if (params.user) search.append('user', params.user);
    if (params.user_id !== undefined) search.append('user_id', String(params.user_id));
    const url = `${this.baseUrl}/api/access-logs/usage${search.toString() ? `?${search.toString()}` : ''}`;

    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * List integration tests available to run (admin-only)
   */
  async listIntegrationTests(): Promise<{ tests: Array<{ id: string; name: string; description: string; layer: 'frontend' | 'backend'; path: string }> }> {
    const url = `${this.baseUrl}/api/admin/integration-tests/`;
    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * Run a single integration test by id (admin-only)
   */
  async runIntegrationTest(testId: string): Promise<any> {
    const url = `${this.baseUrl}/api/admin/integration-tests/run`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ test_id: testId }),
    });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /**
   * Run all integration suites from the admin allowlist
   */
  async runAllIntegrationTests(): Promise<any> {
    const url = `${this.baseUrl}/api/admin/integration-tests/run-all`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({}),
    });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /** GET /api/week-plan — load current user's weekly outfit plan */
  async getWeekPlan(): Promise<WeekPlan> {
    const url = `${this.baseUrl}/api/week-plan`;
    const response = await this.fetchWithLogging(url, {
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to load week plan' }));
      throw new Error(error.detail || 'Failed to load week plan');
    }
    return await response.json();
  }

  /** PUT /api/week-plan — upsert plan (days, style, reminder, timezone) */
  async putWeekPlan(body: WeekPlanUpsertRequest): Promise<WeekPlan> {
    const url = `${this.baseUrl}/api/week-plan`;
    const response = await this.fetchWithLogging(url, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to save week plan' }));
      throw new Error(error.detail || 'Failed to save week plan');
    }
    return await response.json();
  }

  /** POST /api/week-plan/generate — generate outfits for enabled days or one day */
  async generateWeekPlan(body?: WeekPlanGenerateRequest): Promise<WeekPlan> {
    const url = `${this.baseUrl}/api/week-plan/generate`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(body ?? {}),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to generate week plan' }));
      throw new Error(error.detail || 'Failed to generate week plan');
    }
    return await response.json();
  }

  /** GET /api/week-plan/today — today's planned day + outfit */
  async getWeekPlanToday(): Promise<WeekPlanToday> {
    const url = `${this.baseUrl}/api/week-plan/today`;
    const response = await this.fetchWithLogging(url, {
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to load today\'s plan' }));
      throw new Error(error.detail || "Failed to load today's plan");
    }
    return await response.json();
  }

  /** DELETE /api/week-plan — clear plan and stored outfits */
  async deleteWeekPlan(): Promise<void> {
    const url = `${this.baseUrl}/api/week-plan`;
    const response = await this.fetchWithLogging(url, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to clear week plan' }));
      throw new Error(error.detail || 'Failed to clear week plan');
    }
  }

  /** GET /api/week-plan/history — list recent plan snapshots */
  async getWeekPlanHistory(): Promise<WeekPlanHistoryListResponse> {
    const url = `${this.baseUrl}/api/week-plan/history`;
    const response = await this.fetchWithLogging(url, {
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to load week plan history',
      }));
      throw new Error(error.detail || 'Failed to load week plan history');
    }
    return await response.json();
  }

  /** POST /api/week-plan/history/{id}/restore — restore snapshot as current plan */
  async restoreWeekPlanHistory(historyId: number): Promise<WeekPlan> {
    const url = `${this.baseUrl}/api/week-plan/history/${historyId}/restore`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to restore week plan',
      }));
      throw new Error(error.detail || 'Failed to restore week plan');
    }
    return await response.json();
  }

  /** GET /api/week-plan/presets — list named configurations */
  async getWeekPlanPresets(): Promise<WeekPlanPresetListResponse> {
    const url = `${this.baseUrl}/api/week-plan/presets`;
    const response = await this.fetchWithLogging(url, {
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to load saved configurations',
      }));
      throw new Error(error.detail || 'Failed to load saved configurations');
    }
    return await response.json();
  }

  /** POST /api/week-plan/presets — create named configuration */
  async createWeekPlanPreset(body: WeekPlanPresetCreateRequest): Promise<WeekPlanPresetItem> {
    const url = `${this.baseUrl}/api/week-plan/presets`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to save configuration',
      }));
      throw new Error(error.detail || 'Failed to save configuration');
    }
    return await response.json();
  }

  /** PUT /api/week-plan/presets/{id} — rename or replace configuration */
  async updateWeekPlanPreset(
    presetId: number,
    body: WeekPlanPresetUpdateRequest
  ): Promise<WeekPlanPresetItem> {
    const url = `${this.baseUrl}/api/week-plan/presets/${presetId}`;
    const response = await this.fetchWithLogging(url, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to update configuration',
      }));
      throw new Error(error.detail || 'Failed to update configuration');
    }
    return await response.json();
  }

  /** DELETE /api/week-plan/presets/{id} */
  async deleteWeekPlanPreset(presetId: number): Promise<void> {
    const url = `${this.baseUrl}/api/week-plan/presets/${presetId}`;
    const response = await this.fetchWithLogging(url, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to delete configuration',
      }));
      throw new Error(error.detail || 'Failed to delete configuration');
    }
  }

  /** POST /api/week-plan/presets/{id}/apply — apply config; clears outfits */
  async applyWeekPlanPreset(presetId: number): Promise<WeekPlan> {
    const url = `${this.baseUrl}/api/week-plan/presets/${presetId}/apply`;
    const response = await this.fetchWithLogging(url, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to load configuration',
      }));
      throw new Error(error.detail || 'Failed to load configuration');
    }
    return await response.json();
  }

  /** PATCH /api/admin/users/{id}/week-plan-preset-limit — admin override */
  async patchWeekPlanPresetLimit(
    userId: number,
    body: WeekPlanPresetLimitPatchRequest
  ): Promise<WeekPlanPresetLimitPatchResponse> {
    const url = `${this.baseUrl}/api/admin/users/${userId}/week-plan-preset-limit`;
    const response = await this.fetchWithLogging(url, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to update preset limit',
      }));
      throw new Error(error.detail || 'Failed to update preset limit');
    }
    return await response.json();
  }

  /** POST /api/error-events — client error ingest (auth optional) */
  async reportClientErrorEvent(payload: {
    error_code: string;
    message: string;
    stack?: string;
    detail?: string;
    status_code?: number;
    endpoint?: string;
    method?: string;
    route?: string;
    platform?: string;
    context?: Record<string, unknown>;
  }): Promise<{ id: number; fingerprint: string }> {
    const url = `${this.baseUrl}/api/error-events`;
    const response = await fetch(url, {
      method: 'POST',
      headers: this.getHeaders(true, false),
      body: JSON.stringify({ platform: 'web', ...payload }),
    });
    if (!response.ok) {
      throw new Error(`Failed to report error (${response.status})`);
    }
    return await response.json();
  }

  /** GET /api/admin/error-events — admin error list */
  async getErrorEvents(
    params: {
      source?: string;
      error_code?: string;
      user?: string;
      user_id?: number;
      start_date?: string;
      end_date?: string;
      resolved?: boolean;
      limit?: number;
      offset?: number;
    } = {}
  ): Promise<any> {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '') return;
      search.append(k, String(v));
    });
    const url = `${this.baseUrl}/api/admin/error-events${search.toString() ? `?${search.toString()}` : ''}`;
    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const error: ApiError = await response.json();
        errorMessage = error.detail || errorMessage;
      } catch {
        // ignore
      }
      throw new Error(errorMessage);
    }
    return await response.json();
  }

  /** GET /api/admin/error-events/{id} */
  async getErrorEvent(eventId: number): Promise<any> {
    const url = `${this.baseUrl}/api/admin/error-events/${eventId}`;
    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to load error event' }));
      throw new Error(error.detail || 'Failed to load error event');
    }
    return await response.json();
  }

  /** PATCH /api/admin/error-events/{id}/resolved */
  async markErrorEventResolved(eventId: number, resolved: boolean = true): Promise<any> {
    const url = `${this.baseUrl}/api/admin/error-events/${eventId}/resolved?resolved=${resolved}`;
    const response = await this.fetchWithLogging(url, {
      method: 'PATCH',
      headers: this.getHeaders(),
    });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({ detail: 'Failed to update error event' }));
      throw new Error(error.detail || 'Failed to update error event');
    }
    return await response.json();
  }

  /**
   * GET /api/capabilities — authenticated additive feature flags.
   * Returns only booleans; it never carries or accepts images.
   */
  async getCapabilities(): Promise<CapabilitiesResponse> {
    const url = `${this.baseUrl}/api/capabilities`;
    const response = await this.fetchWithLogging(url, { headers: this.getHeaders() });
    if (!response.ok) {
      const error: ApiError = await response.json().catch(() => ({
        detail: 'Failed to load capabilities',
      }));
      throw new Error(error.detail || 'Failed to load capabilities');
    }
    return await response.json();
  }
}

// Export singleton instance
const apiService = new ApiService();
export default apiService;

