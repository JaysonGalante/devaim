<script setup lang="ts">
import { useImport } from '../application/use-import.ts';
import ImportSection from './ImportSection.vue';

// Settings → Import, on what Claude Code holds. The settings view scans it again each time it shows the section:
// nothing tells devaim when Claude Code changes.
const { scan, isScanning, scanError, scannedAt, results, importError, scanAgain, importItems } = useImport();
</script>

<template>
  <ImportSection
    :scan="scan"
    :is-scanning="isScanning"
    :scan-error="scanError"
    :scanned-at="scannedAt"
    :results="results"
    :import-error="importError"
    @scan-again="scanAgain"
    @import="importItems"
  />
</template>
