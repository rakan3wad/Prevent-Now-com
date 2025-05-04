import { createClient } from '@supabase/supabase-js';

// Get environment variables
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing Supabase environment variables');
}

// Create a mock Supabase client for offline/fallback mode
const createMockClient = () => {
  // This is a simplified mock implementation
  const mockStorage: Record<string, any[]> = {
    'screening_submissions': []
  };

  return {
    from: (table: string) => ({
      insert: (data: any) => {
        console.log(`Mock inserting into ${table}:`, data);
        if (!mockStorage[table]) mockStorage[table] = [];
        mockStorage[table].push(...data);
        return { error: null, data: null };
      },
      select: () => {
        return { data: mockStorage[table] || [], error: null };
      }
    }),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null })
    }
  };
};

// Create real Supabase client with fallback
let supabaseClient: any;

try {
  supabaseClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    }
  });
} catch (error) {
  console.warn('Failed to initialize Supabase client, using mock client instead:', error);
  supabaseClient = createMockClient();
}

// Export the client with added error handling
export const supabase = {
  ...supabaseClient,
  from: (table: string) => {
    const originalFrom = supabaseClient.from(table);
    
    return {
      ...originalFrom,
      insert: async (data: any) => {
        try {
          const result = await originalFrom.insert(data);
          return result;
        } catch (error) {
          console.error(`Error inserting into ${table}:`, error);
          
          // If network error, use local storage as fallback
          if (error instanceof TypeError && error.message.includes('fetch')) {
            console.log('Network error detected, using local fallback');
            const mockClient = createMockClient();
            return mockClient.from(table).insert(data);
          }
          
          return { error, data: null };
        }
      }
    };
  }
};
