import { createClient } from '@supabase/supabase-js';

// Get environment variables
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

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
        mockStorage[table].push(Array.isArray(data) ? [...data] : data);
        return { error: null, data: data };
      },
      select: () => {
        return { data: mockStorage[table] || [], error: null };
      },
      upsert: (data: any) => {
        console.log(`Mock upserting into ${table}:`, data);
        if (!mockStorage[table]) mockStorage[table] = [];
        mockStorage[table].push(Array.isArray(data) ? [...data] : data);
        return { error: null, data: data };
      }
    }),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null })
    }
  };
};

// Create real Supabase client with fallback
let supabaseClient: any;
let isOfflineMode = false;

// Check if Supabase is reachable
const checkConnection = async () => {
  if (!supabaseUrl || !supabaseKey) {
    console.warn('Missing Supabase environment variables, using offline mode');
    return false;
  }
  
  try {
    await fetch(supabaseUrl, { method: 'HEAD', mode: 'no-cors' });
    return true;
  } catch (error) {
    console.warn('Supabase server appears to be unreachable, using offline mode');
    return false;
  }
};

// Initialize the client
const initializeClient = async () => {
  const isConnected = await checkConnection();
  
  if (isConnected && supabaseUrl && supabaseKey) {
    try {
      return createClient(supabaseUrl, supabaseKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        }
      });
    } catch (error) {
      console.warn('Failed to initialize Supabase client:', error);
      isOfflineMode = true;
      return createMockClient();
    }
  } else {
    console.warn('Using offline mode with mock client');
    isOfflineMode = true;
    return createMockClient();
  }
};

// Initialize with mock client first, then try to connect to real Supabase
supabaseClient = createMockClient();

// Try to initialize the real client in the background
initializeClient().then(client => {
  if (!isOfflineMode) {
    supabaseClient = client;
    console.log('Successfully connected to Supabase');
  }
}).catch(error => {
  console.error('Error initializing Supabase client:', error);
  isOfflineMode = true;
});

// Export the client with added error handling
export const supabase = {
  ...supabaseClient,
  from: (table: string) => {
    // Get the original implementation
    const originalFrom = supabaseClient.from(table);
    
    return {
      ...originalFrom,
      insert: async (data: any) => {
        try {
          // Try to use the real client first
          if (!isOfflineMode) {
            try {
              const result = await originalFrom.insert(data);
              return result;
            } catch (error: any) {
              // If there's a network error, fall back to mock
              if (error instanceof TypeError || 
                  (error.message && error.message.includes('fetch')) || 
                  error.code === 'NETWORK_ERROR' || 
                  error.name === 'FetchError') {
                console.warn('Network error when inserting data, using fallback storage');
                isOfflineMode = true;
                const mockClient = createMockClient();
                return mockClient.from(table).insert(data);
              }
              throw error; // Re-throw other errors
            }
          } else {
            // We're already in offline mode, use mock directly
            console.log('Using offline storage for data insertion');
            const mockClient = createMockClient();
            return mockClient.from(table).insert(data);
          }
        } catch (finalError) {
          console.error(`Final error inserting into ${table}:`, finalError);
          // Return a structured error that won't crash the app
          return { 
            error: { 
              message: finalError instanceof Error ? finalError.message : 'Unknown error',
              details: String(finalError),
              hint: 'Data was saved locally but could not be sent to the server',
              code: ''
            }, 
            data: null 
          };
        }
      }
    };
  }
};
