#pragma once
#include <stddef.h>
#include <string.h>

namespace settingsPublish {

// One writer per temporary path. Preserve the destination until a complete write.
template<class Fs, class Writer>
bool publish(Fs& fs, const char* temp, const char* destination, size_t expected, Writer write) {
    if (!temp || !destination || !strcmp(temp, destination)) {
        return false;
    }
    auto file = fs.open(temp, "w");
    if (!file) {
        return false;
    }
    const size_t written = write(file);
    file.close();
    if (written != expected || !fs.rename(temp, destination)) {
        fs.remove(temp);
        return false;
    }
    return true;
}

template<class Fs, class Text>
bool saveText(Fs& fs, const char* temp, const char* destination, const Text& content) {
    return publish(fs, temp, destination, content.length(), [&](decltype(fs.open(temp, "w"))& file) {
        const size_t count = file.print(content);
        file.flush();
        return count;
    });
}

template<class Fs, class Document>
bool saveJson(Fs& fs, const char* temp, const char* destination, const Document& doc) {
    return !doc.overflowed() && publish(fs, temp, destination, measureJson(doc),
        [&](decltype(fs.open(temp, "w"))& file) {
            return serializeJson(doc, file);
        });
}

} // namespace settingsPublish
