import { publicDestination } from './public-entry.mjs'

const destination = publicDestination(new URL(location.href))
if (destination) location.replace(destination)
else void import('./main')
