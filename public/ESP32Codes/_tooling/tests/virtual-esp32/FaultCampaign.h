#pragma once
#include "VirtualEsp32.h"
#include <cstdio>

namespace virtualEsp {

// Re-seed persistent state before each cut. The final uncut pass establishes
// the checkpoint count and catches a missing commit or a vacuous campaign.
template<class Seed, class Save, class Recover>
void campaign(const char* name, const char* commit, Seed seed, Save save, Recover recover) {
    unsigned publications = 0;
    for (unsigned point = 1; point <= 512; ++point) {
        seed();
        board.cutAfter = point;
        bool complete = false;
        std::string stage;
        try {
            save();
            complete = true;
            board.cutAfter = 0;
        } catch (const PowerCut& cut) {
            stage = cut.stage;
        }
        const bool committed = stage == commit;
        if (committed) {
            ++publications;
        }
        if (!recover(complete || committed)) {
            std::fprintf(stderr, "Recovery mismatch in %s at %u (%s)\n", name, point, stage.c_str());
            std::abort();
        }
        if (complete) {
            assert(point > 2 && publications == 1);
            std::printf("Campaign %s passed %u cuts\n", name, point - 1);
            return;
        }
    }
    std::abort();
}
} // namespace virtualEsp
