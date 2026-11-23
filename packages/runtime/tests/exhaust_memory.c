#include <stdlib.h>
#include <string.h>
#include <stdio.h>

int main(int argc, char* argv[]) {
    int target_mb = (argc > 1) ? atoi(argv[1]) : 64;
    printf("[exhaust_memory] Allocating %d MB (touching each page)...\n", target_mb);
    for (int i = 1; i <= target_mb; ++i) {
        void* p = malloc(1024 * 1024);
        if (!p) {
            printf("[exhaust_memory] malloc() returned NULL at %d MB\n", i);
            return 1;
        }
        memset(p, 0xAA, 1024 * 1024); // Dirty the page to trigger physical allocation
        printf("[exhaust_memory] Allocated and touched %d MB\n", i);
    }
    printf("[exhaust_memory] Successfully allocated all %d MB!\n", target_mb);
    return 0;
}
