<script setup lang="ts">
import type { GraphLine } from '../domain/git-tree.ts';

// A line of the graph of the commits, with the end of the line, as the graph is preformatted text.
const { line } = defineProps<{ line: GraphLine }>();
</script>

<template>
  <span v-if="line.commit">
    <span class="graph-edge">{{ line.edges }}</span>
    <span class="graph-hash">{{ line.commit.hash }}</span>
    <span v-if="line.commit.decoration" class="graph-decoration">{{ line.commit.decoration }}</span>
    <span>{{ `${line.commit.subject}\n` }}</span>
  </span>
  <span v-else class="graph-edge">{{ `${line.edges}\n` }}</span>
</template>
