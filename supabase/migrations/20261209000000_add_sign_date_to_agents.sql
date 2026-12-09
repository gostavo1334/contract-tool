-- Add sign_date column to public.agents for storing the agent's original contract sign date (DD/MM/YYYY)
alter table public.agents
  add column if not exists sign_date text not null default '';
