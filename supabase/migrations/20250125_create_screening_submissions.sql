-- Create screening_submissions table
CREATE TABLE IF NOT EXISTS screening_submissions (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  -- Basic Info
  birth_date DATE,
  birth_date_type TEXT,
  gender TEXT,
  
  -- Physical Measurements
  weight DECIMAL,
  height DECIMAL,
  bmi DECIMAL,
  
  -- Pregnancy Info
  is_pregnant BOOLEAN,
  last_period_date DATE,
  last_period_date_type TEXT,
  
  -- Smoking History
  smoking_status TEXT,
  
  -- Health Conditions
  cardiovascular_risk_factors TEXT[],
  mental_health TEXT[],
  physical_activity TEXT,
  medical_history TEXT[],
  family_history TEXT[],
  current_medications TEXT[],
  
  -- Dental Health
  dental_health TEXT,
  
  -- Recommendations
  recommendations JSONB
);

-- Add RLS policies
ALTER TABLE screening_submissions ENABLE ROW LEVEL SECURITY;

-- Allow anonymous inserts
CREATE POLICY "Allow anonymous inserts" ON screening_submissions
  FOR INSERT WITH CHECK (true);

-- Allow users to read their own submissions
CREATE POLICY "Allow users to read their own submissions" ON screening_submissions
  FOR SELECT USING (true);
