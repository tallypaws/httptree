<script lang="ts">
  let { label }: { label: string } = $props();
  let n = $state(0);
</script>

<button onclick={() => n++}>{label}: {n}</button>

<style>
  @reference "tailwindcss";

  button {
    @apply rounded bg-sky-600 px-3 py-1 text-white hover:bg-sky-700;
  }
</style>
