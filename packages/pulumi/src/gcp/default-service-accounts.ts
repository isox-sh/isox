import { GCP_PROJECT_NUMBER } from './config'

// Compute Engine Service Agent
export const saComputeEngine = `serviceAccount:${GCP_PROJECT_NUMBER}-compute@developer.gserviceaccount.com`
