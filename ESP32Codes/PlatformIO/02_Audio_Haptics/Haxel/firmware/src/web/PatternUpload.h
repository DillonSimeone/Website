#pragma once
#include <cstddef>
#include <cstring>

namespace haxel::web {

// The BLE client sends ordered pieces. Only a new sequence zero may restart.
enum class UploadResult { Rejected, Pending, Complete };

template<class Text>
class PatternUpload {
public:
    static constexpr size_t maxBytes = 16384;

    UploadResult accept(const char* id, const char* name, const char* chunk, int seq, int total) {
        if (!id || !*id || !chunk || total < 1 || seq < 0 || seq >= total ||
            static_cast<size_t>(total) > maxBytes) {
            return reject();
        }
        if (seq == 0) {
            reset();
            id_ = id;
            name_ = name ? name : "";
            total_ = total;
        }
        const size_t length = std::strlen(chunk);
        if (seq != next_ || total != total_ || id_ != id || length > maxBytes - code_.length()) {
            return reject();
        }
        const size_t expected = code_.length() + length;
        code_ += chunk;
        if (code_.length() != expected) {
            return reject();
        }
        ++next_;
        return next_ == total_ ? UploadResult::Complete : UploadResult::Pending;
    }

    void reset() {
        id_ = "";
        name_ = "";
        code_ = "";
        total_ = 0;
        next_ = 0;
    }

    const char* id() const { return id_.c_str(); }
    const char* name() const { return name_.c_str(); }
    const char* code() const { return code_.c_str(); }

private:
    UploadResult reject() {
        reset();
        return UploadResult::Rejected;
    }

    Text id_;
    Text name_;
    Text code_;
    int total_ = 0;
    int next_ = 0;
};

} // namespace haxel::web
